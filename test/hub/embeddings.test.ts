import { describe, expect, it, vi } from "vitest";
import { HttpEmbeddingProvider, validateEmbedding, type EmbeddingConfig } from "../../src/hub/repository/embeddings.js";

function provider(response: unknown, config: Partial<EmbeddingConfig> = {}) {
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json(response));
  return {
    request,
    embeddings: new HttpEmbeddingProvider({
      provider: "ollama", model: "test-model", dimensions: 2,
      baseUrl: "http://localhost:11434", ...config,
    }, request),
  };
}

describe("embedding adapters", () => {
  it("uses the configured Ollama endpoint and preserves separate query/document prefixes", async () => {
    const { request, embeddings } = provider({ embeddings: [[1, 2]] }, {
      baseUrl: "http://lab:11434/", queryPrefix: "query: ", documentPrefix: "passage: ",
    });
    expect(await embeddings.embedQuery("ROP")).toEqual([1, 2]);
    expect(request.mock.calls[0][0]).toBe("http://lab:11434/api/embed");
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({
      model: "test-model", input: ["query: ROP"], truncate: false,
    });
    expect(request.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
    request.mockResolvedValueOnce(Response.json({ embeddings: [[2, 1]] }));
    await embeddings.embedDocuments(["evidence"]);
    expect(JSON.parse(String(request.mock.calls[1][1]?.body)).input).toEqual(["passage: evidence"]);
  });

  it("restores compatible API input order and applies only the embedding credential", async () => {
    const { request, embeddings } = provider({ data: [
      { index: 1, embedding: [2, 1] }, { index: 0, embedding: [1, 2] },
    ] }, { provider: "openai-compatible", baseUrl: "https://models.example/v1", apiKey: "embedding-key" });
    expect(await embeddings.embedDocuments(["first", "second"])).toEqual([[1, 2], [2, 1]]);
    expect(request.mock.calls[0][0]).toBe("https://models.example/v1/embeddings");
    expect(request.mock.calls[0][1]?.headers).toEqual({
      "Content-Type": "application/json", Authorization: "Bearer embedding-key",
    });
  });

  it("bounds batch size and makes no requests for an empty batch", async () => {
    const { request, embeddings } = provider({ embeddings: [[1, 2]] }, { batchSize: 1 });
    request.mockImplementation(async () => Response.json({ embeddings: [[1, 2]] }));
    expect(await embeddings.embedDocuments([])).toEqual([]);
    expect(request).not.toHaveBeenCalled();
    expect(await embeddings.embedDocuments(["a", "b", "c"])).toHaveLength(3);
    expect(request).toHaveBeenCalledTimes(3);
  });

  it.each([
    { embeddings: [] },
    { embeddings: [[1]] },
    { embeddings: [[0, 0]] },
    { embeddings: [["1", 2]] },
  ])("rejects invalid vectors instead of storing them: %j", async (response) => {
    await expect(provider(response).embeddings.embedQuery("test")).rejects.toThrow();
  });

  it("rejects duplicate indexes and propagates endpoint failures without exposing its response body", async () => {
    const { embeddings, request } = provider({ data: [
      { index: 0, embedding: [1, 2] }, { index: 0, embedding: [2, 1] },
    ] }, { provider: "openai-compatible" });
    await expect(embeddings.embedDocuments(["a", "b"])).rejects.toThrow("indexes");
    request.mockResolvedValueOnce(new Response("private server details", { status: 503 }));
    await expect(embeddings.embedQuery("a")).rejects.toThrow("Embedding endpoint returned HTTP 503");
    expect(() => validateEmbedding([Infinity, 1], 2)).toThrow();
  });

  it("changes embedding space for model/prefix changes, and permits an explicit portable model identity", () => {
    const first = provider({}, { model: "model-a" }).embeddings;
    expect(provider({}, { model: "model-b" }).embeddings.space.id).not.toBe(first.space.id);
    expect(provider({}, { model: "model-a", queryPrefix: "query: " }).embeddings.space.id).not.toBe(first.space.id);
    const local = provider({}, { spaceId: "pinned-model-revision" }).embeddings;
    const remote = provider({}, {
      provider: "openai-compatible", baseUrl: "https://models.example/v1", spaceId: "pinned-model-revision",
    }).embeddings;
    expect(remote.space).toEqual(local.space);
  });
});
