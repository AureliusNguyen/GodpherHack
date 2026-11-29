import { randomUUID } from "node:crypto";
import { renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RunBundle } from "../runbundle/writer.js";
import { agentLoop, type AgentLoopParams } from "./loop.js";
import type { AgentEvent, ProviderMessage } from "./types.js";

export class AgentSession {
  private history: ProviderMessage[] = [];
  private controller: AbortController | null = null;
  private bundle: RunBundle | null = null;
  private latestOutput: string | null = null;

  constructor(private readonly challengeDir: string, private readonly storageDir = challengeDir) {}

  get runId(): string | null {
    return this.bundle?.runId ?? null;
  }

  get runDirectory(): string | null {
    return this.bundle?.runDir ?? null;
  }

  get lastOutput(): string | null {
    return this.latestOutput;
  }

  get isRunning(): boolean {
    return this.controller !== null;
  }

  get status() {
    return this.bundle?.getMetadata().status ?? null;
  }

  cancel(): void {
    this.controller?.abort();
  }

  async *run(params: Omit<AgentLoopParams, "history" | "onToolOutput">): AsyncGenerator<AgentEvent> {
    if (this.controller) throw new Error("An investigation is already running");
    this.bundle ??= RunBundle.create(this.storageDir, { challengeDir: this.challengeDir });
    const bundle = this.bundle;
    const controller = new AbortController();
    this.controller = controller;
    const signal = params.signal ? AbortSignal.any([params.signal, controller.signal]) : controller.signal;
    let status: "completed" | "failure" | "cancelled" = "cancelled";
    try {
      bundle.beginTurn();
      for await (const event of agentLoop({
        ...params,
        signal,
        history: this.history,
        onToolOutput: (output) => {
          this.latestOutput = output;
          const path = join(bundle.artifactsDir, `${randomUUID()}.txt`);
          writeFileSync(path, output, { encoding: "utf8", mode: 0o600 });
          const lines = output.split("\n");
          const bounded = Buffer.from(output).subarray(0, 32_000).toString("utf8");
          const preview = bounded.split("\n").slice(0, 100).join("\n");
          return preview === output ? output : `${preview}\n[Full output: ${path}; ${lines.length} lines]`;
        },
      })) {
        bundle.eventLogger.log("agent.event", event.type, { data: { event } });
        this.saveHistory(bundle);
        if (event.type === "turn_complete") status = "completed";
        if (event.type === "error") status = "failure";
        yield event;
      }
    } catch (error) {
      status = signal.aborted ? "cancelled" : "failure";
      throw error;
    } finally {
      controller.abort();
      this.controller = null;
      this.saveHistory(bundle);
      bundle.complete(status);
    }
  }

  private saveHistory(bundle: RunBundle): void {
    const path = join(bundle.runDir, "conversation.json");
    const temporary = `${path}.tmp`;
    writeFileSync(temporary, JSON.stringify(this.history, null, 2), { encoding: "utf8", mode: 0o600 });
    renameSync(temporary, path);
  }
}
