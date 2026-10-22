import React, { useCallback, useEffect, useRef, useState } from "react";
import { basename, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { Box, Text, render, useApp, useInput, useStdout } from "ink";
import { PROVIDERS, PROVIDER_MODELS, createProvider, resolveApiKey, type Provider, type ProviderSlug } from "../providers/index.js";
import { createBuiltinTools, createWriteupTools, createQemuTools, buildSystemPrompt, McpToolBridge, type AgentEvent } from "../agent/index.js";
import { AgentSession } from "../agent/session.js";
import { GHIDRA_TOOL_DEFINITIONS, createGhidraAdapter, IDA_TOOL_DEFINITIONS, createIdaAdapter } from "../tools/index.js";
import { CollabClient } from "../client/collab-client.js";
import { loginWithGithub, readStoredToken } from "../client/auth-client.js";
import { configuredHubUrl } from "../shared/urls.js";
import { Activity, ChoiceSelector, Composer, Transcript, toolSummary, type TranscriptMessage } from "./components.js";

interface User {
  sub: string;
  login: string;
}

interface Choice {
  title: string;
  options: string[];
  select: (value: string) => void;
}

export interface AppProps {
  challengeDir?: string;
  hubUrl?: string;
  initialProvider?: Provider;
  initialModel?: string;
}

function storedUser(hub?: string): User | null {
  if (!hub) return null;
  const token = readStoredToken(hub);
  if (!token) return null;
  try {
    const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    if (typeof claims.sub !== "string" || typeof claims.login !== "string") return null;
    if (typeof claims.exp !== "number" || claims.exp * 1000 <= Date.now()) return null;
    return { sub: claims.sub, login: claims.login };
  } catch {
    return null;
  }
}

function cleanText(value: string): string {
  return stripVTControlCharacters(value).replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "");
}

function useTerminalSize() {
  const { stdout } = useStdout();
  const measure = useCallback(() => {
    const terminal = stdout as NodeJS.WriteStream;
    return { columns: Math.max(20, terminal.columns || 80), rows: Math.max(10, terminal.rows || 24) };
  }, [stdout]);
  const [size, setSize] = useState(measure);
  useEffect(() => {
    const resize = () => setSize(measure());
    stdout.on("resize", resize);
    return () => { stdout.off("resize", resize); };
  }, [stdout, measure]);
  return size;
}

export function App({ challengeDir, hubUrl, initialProvider, initialModel }: AppProps) {
  const { exit } = useApp();
  const { columns, rows } = useTerminalSize();
  const cwd = resolve(challengeDir ?? process.cwd());
  const hub = configuredHubUrl(hubUrl);
  const [user, setUser] = useState(() => storedUser(hub));
  const [provider, setProvider] = useState<Provider | null>(initialProvider ?? null);
  const [model, setModel] = useState<string | null>(initialModel ?? (initialProvider ? PROVIDER_MODELS[initialProvider.info.slug][0]?.id ?? null : null));
  const [messages, setMessages] = useState<TranscriptMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState("");
  const [pendingProvider, setPendingProvider] = useState<ProviderSlug | null>(null);
  const [selection, setSelection] = useState(0);
  const [exitArmed, setExitArmed] = useState(false);
  const [details, setDetails] = useState<string | null>(null);
  const [detailOffset, setDetailOffset] = useState(0);
  const [online, setOnline] = useState<number | null>(null);
  const [choice, setChoice] = useState<Choice | null>(() => initialProvider ? null : hub && !user ? authChoice() : providerChoice());
  const counter = useRef(0);
  const session = useRef<AgentSession | null>(null);
  const collaboration = useRef<CollabClient | null>(null);
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const submitted = useRef<string[]>([]);
  const historyIndex = useRef(-1);
  const bridge = useRef<McpToolBridge | null>(null);
  if (!bridge.current) {
    bridge.current = new McpToolBridge([
      { name: "GhidraMCP", promptKey: "ghidra", tools: GHIDRA_TOOL_DEFINITIONS, createAdapter: createGhidraAdapter },
      { name: "IdaProMCP", promptKey: "ida", tools: IDA_TOOL_DEFINITIONS, createAdapter: createIdaAdapter },
    ]);
  }

  const append = useCallback((message: Omit<Extract<TranscriptMessage, { text: string }>, "id"> | Omit<Extract<TranscriptMessage, { type: "tool" }>, "id">) => {
    const entry = { ...message, id: String(++counter.current) } as TranscriptMessage;
    setMessages((previous) => [...previous, entry]);
  }, []);

  useEffect(() => () => {
    session.current?.cancel();
    void bridge.current?.disconnectAll();
    if (exitTimer.current) clearTimeout(exitTimer.current);
  }, []);

  useEffect(() => {
    if (!hub || !user) return;
    const client = new CollabClient(hub, {
      onOpen: () => setOnline(0),
      onClose: () => setOnline(null),
      onPresence: (users) => setOnline(users.length),
    });
    collaboration.current = client;
    client.connect();
    return () => {
      client.close();
      collaboration.current = null;
    };
  }, [hub, user]);

  function providerChoice(): Choice {
    const slugs = (Object.keys(PROVIDERS) as ProviderSlug[]).filter((slug) => slug !== "openai");
    return {
      title: "Choose a model provider",
      options: slugs.map((slug) => PROVIDERS[slug].displayName),
      select: (label) => {
        const slug = slugs.find((value) => PROVIDERS[value].displayName === label)!;
        const key = resolveApiKey(slug);
        if (key) void connectProvider(slug, key);
        else {
          setPendingProvider(slug);
          append({ type: "system", text: `Enter your ${PROVIDERS[slug].name} API key. It is used for this session and hidden from the transcript.` });
        }
      },
    };
  }

  function authChoice(): Choice {
    return {
      title: "Connect to your team Hub",
      options: ["Sign in with GitHub", "Continue locally"],
      select: (value) => {
        if (value === "Continue locally") showChoice(providerChoice());
        else void signIn();
      },
    };
  }

  function showChoice(next: Choice) {
    setSelection(0);
    setChoice(next);
    setInput("");
  }

  async function signIn() {
    if (!hub) return;
    setBusy(true);
    setActivity("Waiting for GitHub sign-in");
    try {
      await loginWithGithub(hub, { onAuthUrl: (url) => append({ type: "system", text: `Open this URL to sign in:\n${url}` }) });
      const identity = storedUser(hub);
      if (!identity) throw new Error("The Hub did not return a valid identity");
      setUser(identity);
      append({ type: "system", text: `Signed in as @${identity.login}.` });
    } catch (error) {
      append({ type: "error", text: `Sign-in failed: ${error instanceof Error ? error.message : String(error)}. You can continue locally.` });
    } finally {
      setBusy(false);
      showChoice(providerChoice());
    }
  }

  async function connectProvider(slug: ProviderSlug, key: string) {
    setBusy(true);
    setActivity(`Connecting to ${PROVIDERS[slug].name}`);
    try {
      const instance = await createProvider(slug, key);
      if (slug === "ollama" && !(await instance.validateKey(key))) throw new Error("Ollama is not reachable. Start Ollama, then select the provider again.");
      setProvider(instance);
      setModel(PROVIDER_MODELS[slug][0]?.id ?? null);
      setPendingProvider(null);
      append({ type: "system", text: `${PROVIDERS[slug].name} connected. Describe the task to begin, or use /help.` });
    } catch (error) {
      append({ type: "error", text: error instanceof Error ? error.message : String(error) });
      if (slug === "ollama") showChoice(providerChoice());
      else setPendingProvider(slug);
    } finally {
      setBusy(false);
      setActivity("");
    }
  }

  function handleEvent(event: AgentEvent) {
    if (event.type === "text") append({ type: "assistant", text: cleanText(event.text) });
    else if (event.type === "tool_call") setActivity(cleanText(toolSummary(event.name, event.input)));
    else if (event.type === "tool_result") {
      append({ type: "tool", name: event.name, output: cleanText(event.output), isError: event.isError, durationMs: event.durationMs });
      setActivity("Reviewing evidence");
    } else if (event.type === "error") append({ type: "error", text: cleanText(event.message) });
  }

  async function investigate(text: string) {
    if (!provider || !bridge.current) return;
    const activeSession = session.current ??= new AgentSession(cwd);
    const tools = [...createBuiltinTools(cwd), ...createWriteupTools(cwd, hub), ...createQemuTools(cwd), ...bridge.current.getTools()];
    const systemPrompt = buildSystemPrompt(cwd, [...bridge.current.getPromptKeys(), "qemu"]);
    setBusy(true);
    setActivity("Thinking");
    collaboration.current?.setActivity(`investigating ${basename(cwd)}`, basename(cwd));
    try {
      for await (const event of activeSession.run({
        provider, tools, systemPrompt, userMessage: text, model: model ?? undefined,
        onEvent: (event) => collaboration.current?.emitAgentEvent(activeSession.runId!, event),
      })) handleEvent(event);
    } catch (error) {
      append({ type: "error", text: cleanText(error instanceof Error ? error.message : String(error)) });
    } finally {
      if (activeSession.status === "cancelled") append({ type: "system", text: "Stopped. Partial results are saved; use /session to find them." });
      setBusy(false);
      setActivity("");
      collaboration.current?.setActivity("idle");
    }
  }

  function submit(value: string) {
    const text = value.trim();
    if (!text || busy) return;
    setInput("");
    if (pendingProvider) {
      void connectProvider(pendingProvider, text);
      return;
    }
    historyIndex.current = -1;
    submitted.current.push(text);
    if (text === "/exit" || text === "/quit") { exit(); return; }
    if (text === "/help") {
      append({ type: "system", text: "/model [id]  Choose a model or enter any supported model ID\n/provider    Change provider\n/new         Start a fresh investigation\n/session     Show saved conversation and artifact location\n/help        Show commands\n/exit        Exit\n\nEsc stops generation. Ctrl+o opens the last tool output; use arrows or Page Up/Down to scroll. ↑↓ recalls previous prompts." });
      return;
    }
    if (text === "/provider") { showChoice(providerChoice()); return; }
    if (text === "/new") {
      session.current = null;
      append({ type: "system", text: "New investigation. Previous conversations and artifacts remain saved." });
      return;
    }
    if (text === "/session") {
      append({ type: "system", text: session.current?.runDirectory ?? "No investigation has started yet." });
      return;
    }
    if (text.startsWith("/model ")) {
      setModel(text.slice(7).trim());
      append({ type: "system", text: `Model set to ${text.slice(7).trim()}.` });
      return;
    }
    if (text === "/model") {
      if (!provider) { showChoice(providerChoice()); return; }
      const models = PROVIDER_MODELS[provider.info.slug];
      showChoice({ title: "Choose a model · /model <id> for another model", options: models.map((entry) => entry.label), select: (label) => setModel(models.find((entry) => entry.label === label)!.id) });
      return;
    }
    if (text.startsWith("/")) { append({ type: "error", text: `Unknown command: ${text.split(/\s/)[0]}. Use /help for commands.` }); return; }
    if (!provider) { append({ type: "system", text: "Choose a provider first, then submit your task." }); showChoice(providerChoice()); return; }
    append({ type: "user", text: cleanText(text) });
    void investigate(text);
  }

  useInput((character, key) => {
    if (key.ctrl && character === "c") {
      if (exitArmed) { session.current?.cancel(); exit(); return; }
      if (session.current?.isRunning) { session.current.cancel(); setActivity("Stopping"); }
      setExitArmed(true);
      if (exitTimer.current) clearTimeout(exitTimer.current);
      exitTimer.current = setTimeout(() => setExitArmed(false), 2000);
      return;
    }
    if (key.escape) {
      if (details !== null) setDetails(null);
      else if (session.current?.isRunning) { session.current.cancel(); setActivity("Stopping"); }
      else if (choice) setChoice(null);
      else if (pendingProvider) { setPendingProvider(null); showChoice(providerChoice()); }
      return;
    }
    if (key.ctrl && character === "o") {
      if (details !== null) setDetails(null);
      else if (session.current?.lastOutput !== null && session.current?.lastOutput !== undefined) { setDetails(cleanText(session.current.lastOutput)); setDetailOffset(0); }
      return;
    }
    if (details !== null) {
      const page = Math.max(1, rows - 6);
      if (key.upArrow || key.pageUp) setDetailOffset((offset) => Math.max(0, offset - (key.pageUp ? page : 1)));
      if (key.downArrow || key.pageDown) setDetailOffset((offset) => Math.min(Math.max(0, details.split("\n").length - page), offset + (key.pageDown ? page : 1)));
      return;
    }
    if (busy) return;
    if (choice) {
      if (key.upArrow) setSelection((value) => (value - 1 + choice.options.length) % choice.options.length);
      if (key.downArrow) setSelection((value) => (value + 1) % choice.options.length);
      if (key.return) { const selected = choice.options[selection]; setChoice(null); choice.select(selected); }
      return;
    }
    if (!pendingProvider && (key.upArrow || key.downArrow) && submitted.current.length > 0) {
      const next = key.upArrow ? Math.min(historyIndex.current + 1, submitted.current.length - 1) : Math.max(-1, historyIndex.current - 1);
      historyIndex.current = next;
      setInput(next < 0 ? "" : submitted.current[submitted.current.length - 1 - next]);
    }
  });

  const detailLines = details?.split("\n") ?? [];
  const modelLabel = model ?? "No model selected";
  return (
    <Box flexDirection="column" width={columns}>
      <Transcript messages={messages} workspace={cwd} />
      {details !== null ? (
        <Box flexDirection="column" paddingX={1}>
          <Text bold>Tool output <Text dimColor>· {detailOffset + 1}/{detailLines.length}</Text></Text>
          {detailLines.slice(detailOffset, detailOffset + Math.max(1, rows - 6)).map((line, index) => <Text key={detailOffset + index} wrap="truncate-end">{line || " "}</Text>)}
          <Text dimColor>↑↓ scroll · pgup/pgdn page · esc close</Text>
        </Box>
      ) : choice ? (
        <ChoiceSelector title={choice.title} options={choice.options} selected={selection} maxVisible={Math.max(1, Math.min(6, rows - 6))} />
      ) : (
        <>
          {busy ? <Activity text={activity} reducedMotion={process.env.GODPHERHACK_REDUCED_MOTION === "1"} cancellable={session.current?.isRunning ?? false} /> : <Box height={1} />}
          <Composer value={input} onChange={setInput} onSubmit={submit} masked={pendingProvider !== null} active={!busy} width={columns} />
        </>
      )}
      <Box paddingX={1} height={1}>
        <Text dimColor wrap="truncate-end">{exitArmed ? "Press ctrl+c again to exit" : `${modelLabel} · ${busy ? "working" : "ready"}${user ? ` · @${user.login}` : ""}${online !== null ? ` · ${online} online` : ""}`}</Text>
      </Box>
      <Box paddingX={1} height={1}><Text dimColor wrap="truncate-end">/help commands · ctrl+o output · {session.current?.isRunning ? "esc stop" : "ctrl+c exit"}</Text></Box>
    </Box>
  );
}

export async function startApp(options?: { challengeDir?: string; hubUrl?: string }) {
  const instance = render(<App challengeDir={options?.challengeDir} hubUrl={options?.hubUrl} />, { exitOnCtrlC: false, maxFps: 30, incrementalRendering: true });
  await instance.waitUntilExit();
}
