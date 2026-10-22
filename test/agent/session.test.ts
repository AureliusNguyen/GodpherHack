import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentSession } from "../../src/agent/session.js";
import type { AgentEvent, ChatResponse } from "../../src/agent/types.js";
import type { Provider } from "../../src/providers/types.js";
import { PROVIDERS } from "../../src/providers/registry.js";

function provider(responses: ChatResponse[]): Provider {
  return {
    info: PROVIDERS.ollama,
    validateKey: async () => true,
    chat: async () => "",
    chatWithTools: vi.fn(async () => {
      const response = responses.shift();
      if (!response) throw new Error("No response configured");
      return response;
    }),
  };
}

async function collect(events: AsyncGenerator<AgentEvent>) {
  const output: AgentEvent[] = [];
  for await (const event of events) output.push(event);
  return output;
}

describe("AgentSession", () => {
  let directory: string;
  beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), "godpherhack-session-")); });
  afterEach(async () => { await rm(directory, { recursive: true, force: true }); });

  it("retains one run across turns and saves complete tool output with bounded model context", async () => {
    const output = Array.from({ length: 500 }, (_, index) => `evidence ${index}`).join("\n");
    const model = provider([
      { content: [{ type: "tool_use", id: "one", name: "inspect", input: {} }], stopReason: "tool_use" },
      { content: [{ type: "text", text: "Initial result" }], stopReason: "end_turn" },
      { content: [{ type: "text", text: "Follow-up result" }], stopReason: "end_turn" },
    ]);
    const session = new AgentSession(directory);
    const tools = [{ definition: { name: "inspect", description: "Inspect evidence", inputSchema: { type: "object" } }, execute: async () => output }];
    await collect(session.run({ provider: model, tools, systemPrompt: "test", userMessage: "Investigate" }));
    const id = session.runId;
    await collect(session.run({ provider: model, tools, systemPrompt: "test", userMessage: "Explain" }));

    expect(session.runId).toBe(id);
    expect(session.lastOutput).toBe(output);
    const artifactDirectory = join(session.runDirectory!, "artifacts");
    const [artifact] = await readdir(artifactDirectory);
    expect(await readFile(join(artifactDirectory, artifact), "utf8")).toBe(output);
    const history = JSON.parse(await readFile(join(session.runDirectory!, "conversation.json"), "utf8"));
    expect(history).toHaveLength(6);
    expect(history[2].content[0].content).toContain("Full output:");
    expect(history[2].content[0].content).not.toContain("evidence 499");
    const metadata = JSON.parse(await readFile(join(session.runDirectory!, "run.json"), "utf8"));
    expect(metadata.status).toBe("completed");
  });

  it("cancels an outstanding model request and accepts a subsequent turn", async () => {
    const model = provider([{ content: [{ type: "text", text: "Recovered" }], stopReason: "end_turn" }]);
    let requestStarted!: () => void;
    const requested = new Promise<void>((resolve) => { requestStarted = resolve; });
    const next = model.chatWithTools!;
    model.chatWithTools = vi.fn().mockImplementationOnce(() => {
      requestStarted();
      return new Promise<ChatResponse>(() => {});
    }).mockImplementation(next);
    const session = new AgentSession(directory);
    const running = collect(session.run({ provider: model, tools: [], systemPrompt: "test", userMessage: "Wait" }));
    await requested;
    session.cancel();
    await running;
    const metadata = JSON.parse(await readFile(join(session.runDirectory!, "run.json"), "utf8"));
    expect(metadata.status).toBe("cancelled");
    expect(await collect(session.run({ provider: model, tools: [], systemPrompt: "test", userMessage: "Continue" }))).toContainEqual({ type: "text", text: "Recovered" });
  });

  it("does not mark a truncated model response as a completed investigation", async () => {
    const session = new AgentSession(directory);
    const events = await collect(session.run({
      provider: provider([{ content: [{ type: "text", text: "Incomplete" }], stopReason: "max_tokens" }]),
      tools: [], systemPrompt: "test", userMessage: "Investigate",
    }));
    expect(events.some((event) => event.type === "turn_complete")).toBe(false);
    const metadata = JSON.parse(await readFile(join(session.runDirectory!, "run.json"), "utf8"));
    expect(metadata.status).toBe("failure");
  });
});
