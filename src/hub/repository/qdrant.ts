import { createHash } from "node:crypto";
import { z } from "zod";
import { QdrantClient } from "@qdrant/js-client-rest";
import { WriteupEntrySchema, type WriteupEntry } from "../schemas/writeup.js";
import { validateEmbedding, type EmbeddingSpace } from "./embeddings.js";
import type { SearchQuery, SearchResult } from "./types.js";
import type { WriteupVectorStore } from "./vector-store.js";

export interface QdrantStoreConfig {
  url: string;
  apiKey?: string;
  collection: string;
  timeoutMs?: number;
}

export type QdrantConnection = Pick<QdrantClient,
  "getCollection" | "createCollection" | "createPayloadIndex" | "query" | "upsert" | "retrieve" | "delete"
>;

function pointId(id: string): string {
  const hash = createHash("sha256").update(id).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`;
}

function hasStatus(error: unknown, status: number): boolean {
  return typeof error === "object" && error !== null && "status" in error && error.status === status;
}

export class QdrantWriteupVectorStore implements WriteupVectorStore {
  private readonly client: QdrantConnection;
  private readonly vectorName: string;
  private ready: Promise<void> | undefined;

  constructor(
    private readonly config: QdrantStoreConfig,
    readonly space: EmbeddingSpace,
    client?: QdrantConnection,
  ) {
    this.client = client ?? new QdrantClient({
      url: config.url,
      apiKey: config.apiKey,
      timeout: config.timeoutMs ?? 30_000,
      checkCompatibility: false,
    });
    this.vectorName = `writeup_v1_${createHash("sha256").update(space.id).digest("hex").slice(0, 24)}`;
  }

  async initialize(): Promise<void> {
    this.ready ??= this.prepare().catch((error: unknown) => {
      this.ready = undefined;
      throw error;
    });
    return this.ready;
  }

  async search(vector: number[] | null, query: SearchQuery): Promise<SearchResult[]> {
    await this.initialize();
    const response = await this.client.query(this.config.collection, {
      ...(vector ? { query: validateEmbedding(vector, this.space.dimensions), using: this.vectorName } : {}),
      limit: query.topK,
      with_payload: true,
      with_vector: false,
      filter: {
        ...(query.category ? { must: [{ key: "category", match: { value: query.category } }] } : {}),
        ...(query.excludeIds?.length ? { must_not: [{ has_id: query.excludeIds.map(pointId) }] } : {}),
      },
    });
    return response.points.map((point) => ({
      entry: WriteupEntrySchema.parse(point.payload),
      similarity: vector ? Math.max(0, Math.min(1, (point.score + 1) / 2)) : 0,
    }));
  }

  async store(entry: WriteupEntry, vector: number[]): Promise<void> {
    await this.initialize();
    await this.client.upsert(this.config.collection, {
      wait: true,
      points: [{
        id: pointId(entry.id),
        vector: { [this.vectorName]: validateEmbedding(vector, this.space.dimensions) },
        payload: WriteupEntrySchema.parse(entry),
      }],
    });
  }

  async getById(id: string): Promise<WriteupEntry | null> {
    await this.initialize();
    const points = await this.client.retrieve(this.config.collection, {
      ids: [pointId(id)], with_payload: true, with_vector: false,
    });
    if (!points.length) return null;
    const entry = WriteupEntrySchema.parse(points[0].payload);
    if (entry.id !== id) throw new Error("Stored writeup ID does not match the requested ID");
    return entry;
  }

  async delete(id: string): Promise<boolean> {
    if (!await this.getById(id)) return false;
    await this.client.delete(this.config.collection, { wait: true, points: [pointId(id)] });
    return true;
  }

  private async prepare(): Promise<void> {
    let collection;
    try {
      collection = await this.client.getCollection(this.config.collection);
    } catch (error) {
      if (!hasStatus(error, 404)) throw error;
      try {
        await this.client.createCollection(this.config.collection, {
          vectors: { [this.vectorName]: { size: this.space.dimensions, distance: "Cosine" } },
        });
      } catch (createError) {
        if (!hasStatus(createError, 409)) throw createError;
      }
      collection = await this.client.getCollection(this.config.collection);
    }
    const vectors = z.record(z.object({ size: z.number(), distance: z.string() }))
      .safeParse(collection.config.params.vectors);
    const vector = vectors.success ? vectors.data[this.vectorName] : undefined;
    if (!vector || vector.size !== this.space.dimensions || vector.distance !== "Cosine") {
      throw new Error(
        "Qdrant collection uses a different embedding space or writeup format; " +
        "choose a new QDRANT_COLLECTION and reindex your sources",
      );
    }
    await this.client.createPayloadIndex(this.config.collection, {
      field_name: "category", field_schema: "keyword", wait: true,
    });
  }
}
