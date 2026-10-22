import { randomUUID } from "node:crypto";
import { QdrantClient } from "@qdrant/js-client-rest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { QdrantWriteupVectorStore } from "../../src/hub/repository/qdrant.js";
import { VectorWriteupRepository } from "../../src/hub/repository/vector-repository.js";
import type { EmbeddingProvider } from "../../src/hub/repository/embeddings.js";
import type { WriteupEntry } from "../../src/hub/schemas/writeup.js";
import { createWriteupRepository } from "../../src/hub/repository/factory.js";

const url = process.env.QDRANT_TEST_URL;

describe.skipIf(!url)("real Qdrant writeup repository", () => {
  const collection = `test-${randomUUID()}`;
  const config = { url: url ?? "http://127.0.0.1:6333", collection };
  const client = new QdrantClient({ url: config.url, checkCompatibility: false });
  const embeddings: EmbeddingProvider = {
    space: { id: "test-model-revision", dimensions: 3 },
    embedQuery: async () => [1, 0, 0],
    embedDocuments: async (texts) => texts.map((text) => text.includes("ROP") ? [1, 0, 0] : [0, 1, 0]),
  };
  const store = new QdrantWriteupVectorStore(config, embeddings.space);
  const repo = new VectorWriteupRepository(embeddings, store);
  const entry: WriteupEntry = {
    id: "content-hash/not-a-uuid", title: "ROP stack pivot", category: "pwn",
    keywords: ["rop"], tools: ["gdb"], executionSteps: ["inspect stack", "pivot"],
    keyInsights: ["small stack"], summary: "Use a second stage", fullWriteup: "Preserve every line\nand code.",
    challengeName: "pivot", createdAt: "2026-10-21T00:00:00Z", sourceUrl: "https://example.com/writeup",
  };

  beforeAll(async () => { await Promise.all([store.initialize(), store.initialize()]); });
  afterAll(async () => { await client.deleteCollection(collection); });

  it("stores complete writeups idempotently and survives a new repository instance", async () => {
    await repo.store(entry);
    await repo.store(entry);
    expect(repo.getIndexGeneration()).toBe(1);
    const reopened = new VectorWriteupRepository(embeddings, new QdrantWriteupVectorStore(config, embeddings.space));
    expect(await reopened.getById(entry.id)).toEqual(entry);
    expect(await reopened.getById("missing")).toBeNull();
    await repo.store({ ...entry, id: "web-entry", title: "SQL injection", category: "web" });
  });

  it("ranks semantic matches and applies category and exclusion filters in the database", async () => {
    const query = { keywords: ["stack"], category: null, topK: 5 };
    const results = await repo.search(query);
    expect(results[0].entry).toEqual(entry);
    expect(results[0].similarity).toBeCloseTo(1);
    expect((await repo.search({ ...query, category: "web" })).map((hit) => hit.entry.id)).toEqual(["web-entry"]);
    expect((await repo.search({ ...query, excludeIds: [entry.id] })).map((hit) => hit.entry.id)).toEqual(["web-entry"]);
    const browsed = await repo.search({ keywords: [], category: "pwn", topK: 5 });
    expect(browsed.map((hit) => hit.entry.id)).toEqual([entry.id]);
    expect(browsed[0].similarity).toBe(0);
  });

  it("refuses a different model even when its dimensions match", async () => {
    const incompatible = new QdrantWriteupVectorStore(config, { ...embeddings.space, id: "another-model" });
    await expect(incompatible.initialize()).rejects.toThrow("reindex");
    const wrongDimensions = new QdrantWriteupVectorStore(config, { ...embeddings.space, dimensions: 4 });
    await expect(wrongDimensions.initialize()).rejects.toThrow("reindex");
    expect(() => new VectorWriteupRepository({ ...embeddings, space: { id: "other", dimensions: 3 } }, store)).toThrow("incompatible");
  });

  it("handles simultaneous initialization from independent Hub instances", async () => {
    const shared = { ...config, collection: `test-${randomUUID()}` };
    try {
      await Promise.all(Array.from({ length: 3 }, () =>
        new QdrantWriteupVectorStore(shared, embeddings.space).initialize(),
      ));
    } finally {
      await client.deleteCollection(shared.collection);
    }
  });

  it("composes API embeddings and real Qdrant through the configured factory", async () => {
    const configuredCollection = `test-${randomUUID()}`;
    const nativeFetch = globalThis.fetch;
    const request = vi.spyOn(globalThis, "fetch").mockImplementation(async (...args) => {
      if (String(args[0]) === "http://embeddings.test/api/embed") {
        return Response.json({ embeddings: [[1, 0, 0]] });
      }
      return nativeFetch(...args);
    });
    try {
      const configured = await createWriteupRepository({
        backend: "qdrant", ...config, collection: configuredCollection,
        embeddings: {
          provider: "ollama", model: "configured-model", dimensions: 3,
          baseUrl: "http://embeddings.test",
        },
      });
      await configured.store(entry);
      expect(await configured.getById(entry.id)).toEqual(entry);
      expect((await configured.search({ keywords: ["ROP"], category: "pwn", topK: 1 }))[0].entry).toEqual(entry);
    } finally {
      request.mockRestore();
      await client.deleteCollection(configuredCollection);
    }
  });

  it("rejects broken embeddings without writing, and propagates storage outages", async () => {
    const invalid = new VectorWriteupRepository({ ...embeddings, embedDocuments: async () => [[0, 1]] }, store);
    await expect(invalid.store({ ...entry, id: "invalid-vector" })).rejects.toThrow("3 dimensions");
    expect(await repo.getById("invalid-vector")).toBeNull();
    const unavailable = new QdrantWriteupVectorStore({ ...config, url: "http://127.0.0.1:1", timeoutMs: 100 }, embeddings.space);
    await expect(unavailable.getById(entry.id)).rejects.toThrow();
  });

  it("deletes persistently and increments the generation only for an existing entry", async () => {
    expect(await repo.delete(entry.id)).toBe(true);
    expect(await repo.delete(entry.id)).toBe(false);
    expect(await repo.getById(entry.id)).toBeNull();
    expect(repo.getIndexGeneration()).toBe(3);
  });
});
