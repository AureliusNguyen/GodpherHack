import { z } from "zod";
import { normalizeBaseUrl } from "../../shared/urls.js";
import { EmbeddingConfigSchema } from "./embeddings.js";

const baseUrl = z.string().transform(normalizeBaseUrl);

export const RepositoryConfigSchema = z.discriminatedUnion("backend", [
  z.object({ backend: z.literal("memory") }),
  z.object({ backend: z.literal("local"), directory: z.string().trim().min(1).optional() }),
  z.object({
    backend: z.literal("pinecone"),
    apiKey: z.string().trim().min(1),
    indexName: z.string().trim().min(1),
    namespace: z.string().trim().min(1).default("writeups"),
  }),
  z.object({
    backend: z.literal("qdrant"),
    url: baseUrl,
    apiKey: z.string().optional(),
    collection: z.string().regex(/^[A-Za-z0-9_-]+$/),
    timeoutMs: z.number().int().positive().default(30_000),
    embeddings: EmbeddingConfigSchema,
  }),
]);

export type RepositoryConfig = z.input<typeof RepositoryConfigSchema>;

export function repositoryConfigFromEnv(env: NodeJS.ProcessEnv = process.env): RepositoryConfig {
  const backend = env.WRITEUP_BACKEND || (env.PINECONE_API_KEY ? "pinecone" : "memory");
  let config: unknown;
  switch (backend) {
    case "memory":
      config = { backend };
      break;
    case "local":
      config = { backend, directory: env.WRITEUP_DIRECTORY || undefined };
      break;
    case "pinecone":
      config = {
        backend,
        apiKey: env.PINECONE_API_KEY,
        indexName: env.PINECONE_INDEX_NAME || "ctf-writeups",
        namespace: env.PINECONE_NAMESPACE || "writeups",
      };
      break;
    case "qdrant": {
      const provider = env.EMBEDDING_PROVIDER || "ollama";
      config = {
        backend,
        url: env.QDRANT_URL || "http://127.0.0.1:6333",
        apiKey: env.QDRANT_API_KEY || undefined,
        collection: env.QDRANT_COLLECTION || "ctf-writeups",
        timeoutMs: env.QDRANT_TIMEOUT_MS ? Number(env.QDRANT_TIMEOUT_MS) : undefined,
        embeddings: {
          provider,
          model: env.EMBEDDING_MODEL,
          dimensions: Number(env.EMBEDDING_DIMENSIONS),
          baseUrl: env.EMBEDDING_BASE_URL || (provider === "ollama" ? "http://127.0.0.1:11434" : undefined),
          apiKey: env.EMBEDDING_API_KEY || undefined,
          spaceId: env.EMBEDDING_SPACE_ID || undefined,
          queryPrefix: env.EMBEDDING_QUERY_PREFIX,
          documentPrefix: env.EMBEDDING_DOCUMENT_PREFIX,
          timeoutMs: env.EMBEDDING_TIMEOUT_MS ? Number(env.EMBEDDING_TIMEOUT_MS) : undefined,
          batchSize: env.EMBEDDING_BATCH_SIZE ? Number(env.EMBEDDING_BATCH_SIZE) : undefined,
        },
      };
      break;
    }
    default:
      throw new Error("WRITEUP_BACKEND must be memory, local, pinecone, or qdrant");
  }
  const result = RepositoryConfigSchema.safeParse(config);
  if (!result.success) {
    const issues = result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Invalid writeup configuration: ${issues.join("; ")}`);
  }
  return result.data;
}
