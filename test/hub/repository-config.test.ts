import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { repositoryConfigFromEnv } from "../../src/hub/repository/config.js";
import { createWriteupRepository } from "../../src/hub/repository/factory.js";
import { configuredHubUrl, normalizeBaseUrl } from "../../src/shared/urls.js";

describe("repository configuration", () => {
  it("preserves legacy selection but lets explicit local settings override cloud credentials", () => {
    expect(repositoryConfigFromEnv({})).toEqual({ backend: "memory" });
    expect(repositoryConfigFromEnv({ PINECONE_API_KEY: "test" }).backend).toBe("pinecone");
    expect(repositoryConfigFromEnv({ WRITEUP_BACKEND: "local", PINECONE_API_KEY: "test" })).toEqual({ backend: "local" });
    expect(() => repositoryConfigFromEnv({ WRITEUP_BACKEND: "typo" })).toThrow("WRITEUP_BACKEND");
    expect(() => repositoryConfigFromEnv({ WRITEUP_BACKEND: "pinecone" })).toThrow("apiKey");
  });

  it("requires model dimensions and a separate endpoint for compatible embeddings", () => {
    expect(() => repositoryConfigFromEnv({ WRITEUP_BACKEND: "qdrant" })).toThrow("dimensions");
    const env = {
      WRITEUP_BACKEND: "qdrant", EMBEDDING_PROVIDER: "openai-compatible",
      EMBEDDING_MODEL: "lab-model", EMBEDDING_DIMENSIONS: "768",
      OLLAMA_BASE_URL: "http://chat-only:11434", LITELLM_API_KEY: "chat-key",
    };
    expect(() => repositoryConfigFromEnv(env)).toThrow("baseUrl");
    const config = repositoryConfigFromEnv({ ...env, EMBEDDING_BASE_URL: "http://embeddings:8080/v1" });
    expect(config.backend).toBe("qdrant");
    if (config.backend !== "qdrant") throw new Error("Expected Qdrant config");
    expect(config.embeddings.apiKey).toBeUndefined();
    expect(config.embeddings.baseUrl).toBe("http://embeddings:8080/v1");
  });

  it("constructs persistent local storage without any embedding service", async () => {
    const directory = await mkdtemp(join(tmpdir(), "godpherhack-repository-"));
    try {
      const config = { backend: "local" as const, directory };
      const entry = {
        id: "local-entry", title: "ROP", category: "pwn" as const, keywords: ["rop"], tools: [],
        executionSteps: ["inspect"], keyInsights: [], summary: "stack", fullWriteup: "evidence",
        challengeName: "test", createdAt: "2026-10-21T00:00:00Z",
      };
      await (await createWriteupRepository(config)).store(entry);
      expect(await (await createWriteupRepository(config)).getById(entry.id)).toEqual(entry);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe("team Hub endpoints", () => {
  it("uses flag, canonical environment, and legacy environment in that order", () => {
    const env = { HUB_BASE_URL: "https://team.example/", HUB_URL: "https://legacy.example" };
    expect(configuredHubUrl("https://override.example///", env)).toBe("https://override.example");
    expect(configuredHubUrl(undefined, env)).toBe("https://team.example");
    expect(configuredHubUrl(undefined, { HUB_URL: "https://legacy.example/" })).toBe("https://legacy.example");
    expect(configuredHubUrl(undefined, {})).toBeUndefined();
    expect(normalizeBaseUrl("https://team.example/ctf/")).toBe("https://team.example/ctf");
  });

  it.each(["file:///tmp/test", "https://user:secret@team.example", "https://team.example?token=test", "https://team.example#test"])(
    "rejects invalid or credential-bearing base URLs: %s", (url) => {
      expect(() => normalizeBaseUrl(url)).toThrow("HTTP(S)");
    },
  );
});
