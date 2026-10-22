import { createHash } from "node:crypto";
import { z } from "zod";
import { normalizeBaseUrl } from "../../shared/urls.js";

export const EmbeddingConfigSchema = z.object({
  provider: z.enum(["ollama", "openai-compatible"]),
  model: z.string().trim().min(1),
  dimensions: z.number().int().positive(),
  baseUrl: z.string().transform(normalizeBaseUrl),
  apiKey: z.string().optional(),
  spaceId: z.string().trim().min(1).optional(),
  queryPrefix: z.string().default(""),
  documentPrefix: z.string().default(""),
  timeoutMs: z.number().int().positive().default(60_000),
  batchSize: z.number().int().min(1).max(256).default(16),
});

export type EmbeddingConfig = z.input<typeof EmbeddingConfigSchema>;

export interface EmbeddingSpace {
  id: string;
  dimensions: number;
}

export interface EmbeddingProvider {
  readonly space: EmbeddingSpace;
  embedQuery(text: string): Promise<number[]>;
  embedDocuments(texts: string[]): Promise<number[][]>;
}

export function validateEmbedding(vector: unknown, dimensions: number): number[] {
  if (!Array.isArray(vector) || vector.length !== dimensions ||
      !vector.every((value) => typeof value === "number" && Number.isFinite(value)) ||
      !vector.some((value) => value !== 0)) {
    throw new Error(`Expected a finite, nonzero embedding with ${dimensions} dimensions`);
  }
  return vector;
}

const OllamaResponseSchema = z.object({ embeddings: z.array(z.array(z.number())) });
const CompatibleResponseSchema = z.object({
  data: z.array(z.object({ index: z.number().int().nonnegative(), embedding: z.array(z.number()) })),
});

export class HttpEmbeddingProvider implements EmbeddingProvider {
  readonly space: EmbeddingSpace;
  private readonly config: z.output<typeof EmbeddingConfigSchema>;

  constructor(config: EmbeddingConfig, private readonly request: typeof fetch = fetch) {
    this.config = EmbeddingConfigSchema.parse(config);
    this.space = {
      id: createHash("sha256").update(JSON.stringify({
        identity: this.config.spaceId ?? `${this.config.provider}/${this.config.model}`,
        dimensions: this.config.dimensions,
        queryPrefix: this.config.queryPrefix,
        documentPrefix: this.config.documentPrefix,
      })).digest("hex"),
      dimensions: this.config.dimensions,
    };
  }

  async embedQuery(text: string): Promise<number[]> {
    const vectors = await this.embed([this.config.queryPrefix + text]);
    return vectors[0];
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    const vectors: number[][] = [];
    for (let offset = 0; offset < texts.length; offset += this.config.batchSize) {
      const batch = texts.slice(offset, offset + this.config.batchSize);
      vectors.push(...await this.embed(batch.map((text) => this.config.documentPrefix + text)));
    }
    return vectors;
  }

  private async embed(texts: string[]): Promise<number[][]> {
    const { provider, model, baseUrl, apiKey, timeoutMs, dimensions } = this.config;
    const path = provider === "ollama" ? "api/embed" : "embeddings";
    const url = `${baseUrl.replace(/\/+$/, "")}/${path}`;
    const response = await this.request(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model,
        input: texts,
        ...(provider === "ollama" ? { truncate: false } : { encoding_format: "float" }),
      }),
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "error",
    });
    if (!response.ok) throw new Error(`Embedding endpoint returned HTTP ${response.status}`);
    const body: unknown = await response.json();
    let vectors: number[][];
    if (provider === "ollama") {
      vectors = OllamaResponseSchema.parse(body).embeddings;
    } else {
      const data = CompatibleResponseSchema.parse(body).data.sort((a, b) => a.index - b.index);
      if (data.some((item, index) => item.index !== index)) {
        throw new Error("Embedding endpoint returned missing or duplicate input indexes");
      }
      vectors = data.map((item) => item.embedding);
    }
    if (vectors.length !== texts.length) {
      throw new Error("Embedding endpoint returned the wrong number of vectors");
    }
    return vectors.map((vector) => validateEmbedding(vector, dimensions));
  }
}
