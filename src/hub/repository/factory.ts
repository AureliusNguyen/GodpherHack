import { HttpEmbeddingProvider } from "./embeddings.js";
import { RepositoryConfigSchema, type RepositoryConfig } from "./config.js";
import type { WriteupRepository } from "./types.js";
import { VectorWriteupRepository } from "./vector-repository.js";

export async function createWriteupRepository(config: RepositoryConfig): Promise<WriteupRepository> {
  const validated = RepositoryConfigSchema.parse(config);
  switch (validated.backend) {
    case "memory": {
      const { InMemoryWriteupRepository } = await import("./in-memory.js");
      return new InMemoryWriteupRepository();
    }
    case "local": {
      const { LocalFileWriteupRepository } = await import("./local-file.js");
      return new LocalFileWriteupRepository(validated.directory);
    }
    case "pinecone": {
      const { PineconeWriteupRepository } = await import("./pinecone.js");
      return new PineconeWriteupRepository(validated);
    }
    case "qdrant": {
      const { QdrantWriteupVectorStore } = await import("./qdrant.js");
      const embeddings = new HttpEmbeddingProvider(validated.embeddings);
      const vectors = new QdrantWriteupVectorStore(validated, embeddings.space);
      await vectors.initialize();
      return new VectorWriteupRepository(embeddings, vectors);
    }
  }
}
