import { WriteupEntrySchema, type WriteupEntry } from "../schemas/writeup.js";
import { validateEmbedding, type EmbeddingProvider } from "./embeddings.js";
import type { SearchQuery, SearchResult, WriteupRepository } from "./types.js";
import type { WriteupVectorStore } from "./vector-store.js";

export class VectorWriteupRepository implements WriteupRepository {
  private indexGeneration = 0;

  constructor(
    private readonly embeddings: EmbeddingProvider,
    private readonly vectors: WriteupVectorStore,
  ) {
    if (embeddings.space.id !== vectors.space.id ||
        embeddings.space.dimensions !== vectors.space.dimensions) {
      throw new Error("Embedding provider and vector store use incompatible embedding spaces");
    }
  }

  async search(query: SearchQuery): Promise<SearchResult[]> {
    if (!Number.isInteger(query.topK) || query.topK < 1 || query.topK > 100) {
      throw new Error("Search topK must be an integer between 1 and 100");
    }
    const text = query.keywords.join(" ").trim();
    const vector = text ? this.validate(await this.embeddings.embedQuery(text)) : null;
    return this.vectors.search(vector, query);
  }

  async store(entry: WriteupEntry): Promise<void> {
    const validated = WriteupEntrySchema.parse(entry);
    if (await this.vectors.getById(validated.id)) return;
    const text = [validated.title, validated.summary, validated.fullWriteup].filter(Boolean).join("\n\n");
    const vectors = await this.embeddings.embedDocuments([text]);
    if (vectors.length !== 1) throw new Error("Expected one document embedding");
    await this.vectors.store(validated, this.validate(vectors[0]));
    this.indexGeneration++;
  }

  getById(id: string): Promise<WriteupEntry | null> {
    return this.vectors.getById(id);
  }

  async delete(id: string): Promise<boolean> {
    const deleted = await this.vectors.delete(id);
    if (deleted) this.indexGeneration++;
    return deleted;
  }

  getIndexGeneration(): number {
    return this.indexGeneration;
  }

  private validate(vector: unknown): number[] {
    return validateEmbedding(vector, this.embeddings.space.dimensions);
  }
}
