import type { WriteupEntry } from "../schemas/writeup.js";
import type { EmbeddingSpace } from "./embeddings.js";
import type { SearchQuery, SearchResult } from "./types.js";

export interface WriteupVectorStore {
  readonly space: EmbeddingSpace;
  search(vector: number[] | null, query: SearchQuery): Promise<SearchResult[]>;
  store(entry: WriteupEntry, vector: number[]): Promise<void>;
  getById(id: string): Promise<WriteupEntry | null>;
  delete(id: string): Promise<boolean>;
}
