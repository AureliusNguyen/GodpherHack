import React from "react";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import { App } from "../../src/ui/App.js";
import type { Provider } from "../../src/providers/types.js";
import { PROVIDERS } from "../../src/providers/registry.js";

describe("terminal workspace", () => {
  let directory: string;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "godpherhack-ui-"));
    vi.stubEnv("HUB_BASE_URL", "");
    vi.stubEnv("HUB_URL", "");
    vi.stubEnv("GODPHERHACK_REDUCED_MOTION", "1");
  });
  afterEach(async () => {
    cleanup();
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true, force: true });
  });

  it("accepts an explicit team Hub without requiring a shell environment setting", async () => {
    const view = render(<App challengeDir={directory} hubUrl="https://team.example/" />);
    await vi.waitFor(() => expect(view.lastFrame()).toContain("Connect to your team Hub"));
  });

  it("runs a task, displays complete output, and preserves the model choice across turns", async () => {
    const provider: Provider = {
      info: PROVIDERS.ollama,
      validateKey: async () => true,
      chat: async () => "",
      chatWithTools: vi.fn(async () => ({ content: [{ type: "text" as const, text: "**Evidence reviewed.**\nA supported conclusion." }], stopReason: "end_turn" as const })),
    };
    const view = render(<App challengeDir={directory} initialProvider={provider} initialModel="local-test" />);
    await vi.waitFor(() => expect(view.lastFrame()).toContain("local-test"));
    view.stdin.write("inspect the challenge");
    await vi.waitFor(() => expect(view.lastFrame()).toContain("inspect the challenge"));
    view.stdin.write("\r");
    await vi.waitFor(() => expect(view.lastFrame()).toContain("A supported conclusion."));
    view.stdin.write("/model custom-local-model");
    await vi.waitFor(() => expect(view.lastFrame()).toContain("/model custom-local-model"));
    view.stdin.write("\r");
    await vi.waitFor(() => expect(view.lastFrame()).toContain("custom-local-model · ready"));
    view.stdin.write("explain the evidence");
    await vi.waitFor(() => expect(view.lastFrame()).toContain("explain the evidence"));
    view.stdin.write("\r");
    await vi.waitFor(() => expect(provider.chatWithTools).toHaveBeenCalledTimes(2));
    expect(vi.mocked(provider.chatWithTools!).mock.calls[1][1]?.model).toBe("custom-local-model");
  });

  it("stops a pending response on escape and returns to an editable composer", async () => {
    const provider: Provider = {
      info: PROVIDERS.ollama,
      validateKey: async () => true,
      chat: async () => "",
      chatWithTools: vi.fn<NonNullable<Provider["chatWithTools"]>>(() => new Promise(() => {})),
    };
    const view = render(<App challengeDir={directory} initialProvider={provider} />);
    await vi.waitFor(() => expect(view.lastFrame()).toContain("ready"));
    view.stdin.write("investigate");
    await vi.waitFor(() => expect(view.lastFrame()).toContain("investigate"));
    view.stdin.write("\r");
    await vi.waitFor(() => expect(provider.chatWithTools).toHaveBeenCalledOnce());
    view.stdin.write("\u001b");
    await vi.waitFor(() => expect(view.lastFrame()).toContain("· ready"));
    view.stdin.write("next task");
    await vi.waitFor(() => expect(view.lastFrame()).toContain("next task"));
  });
});
