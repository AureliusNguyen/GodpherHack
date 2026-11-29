import React from "react";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { render } from "ink";
import { App } from "../../src/ui/App.js";
import { PROVIDERS } from "../../src/providers/registry.js";
import type { Provider } from "../../src/providers/types.js";

const directory = await mkdtemp(join(tmpdir(), "godpherhack-terminal-"));
await writeFile(join(directory, "evidence.txt"), Array.from({ length: 100 }, (_, index) => `Evidence line ${index + 1}`).join("\n"));
const provider: Provider = {
  info: PROVIDERS.ollama,
  validateKey: async () => true,
  chat: async () => "",
  chatWithTools: async (messages, options) => {
    const last = messages.at(-1);
    if (last?.role === "user" && typeof last.content === "string") {
      if (last.content === "long") return { content: [{ type: "text", text: Array.from({ length: 80 }, (_, index) => `Observation ${index + 1}: recorded evidence.`).join("\n") }], stopReason: "end_turn" };
      if (last.content === "wait") return new Promise((_, reject) => options?.signal?.addEventListener("abort", () => reject(options.signal?.reason), { once: true }));
      if (last.content === "inspect") return { content: [{ type: "tool_use", id: "inspection", name: "read_file", input: { path: "evidence.txt" } }], stopReason: "tool_use" };
    }
    return { content: [{ type: "text", text: "**Evidence reviewed.**\nThe investigation completed with recorded artifacts." }], stopReason: "end_turn" };
  },
};

try {
  const instance = render(<App challengeDir={directory} initialProvider={provider} initialModel="local-ui-fixture" />, { exitOnCtrlC: false, maxFps: 30, incrementalRendering: true });
  await instance.waitUntilExit();
} finally {
  await rm(directory, { recursive: true, force: true });
}
