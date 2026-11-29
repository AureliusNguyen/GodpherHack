# Configurable retrieval

The Hub composes two independent contracts: `EmbeddingProvider` generates query/document vectors, and `WriteupVectorStore` stores and searches them. `VectorWriteupRepository` connects those contracts to the existing Hub repository interface. Routes, agent tools, and the terminal do not import a vector-database or embedding SDK. The CLI's chat-provider selection remains independent.

The Qdrant implementation reuses the [official JavaScript SDK](https://github.com/qdrant/qdrant-js). Ollama embeddings use its [documented batch endpoint](https://docs.ollama.com/api/embed). No new orchestration framework or plugin loader is required for these boundaries.

## Backend selection

| `WRITEUP_BACKEND` | Storage | Embedding configuration |
| --- | --- | --- |
| `memory` | Process memory; lost at restart | None; keyword matching |
| `local` | JSON files; `WRITEUP_DIRECTORY` or `~/.godpherhack/writeups` | None; keyword matching |
| `qdrant` | Local or remote Qdrant | Ollama or a compatible embedding API |
| `pinecone` | Existing Pinecone integrated index | Managed by the existing Pinecone index |

Explicit selection takes precedence over installed credentials. Invalid settings fail with an error instead of silently switching backends. If the selector is absent, existing deployments retain the Pinecone-key-or-memory behavior. Select `qdrant` explicitly for the lab; installing its SDK does not upload or index any corpus.

The Pinecone adapter retains its existing integrated embeddings and reranking. It does not use `EMBEDDING_*`; changing to custom embeddings requires a separately provisioned index/adapter. Configuration selects a backend but does not migrate existing data automatically.

## Local deployment

Run Qdrant separately on the lab host. Start Ollama, download an embedding model, and set its actual output dimensions. For example, this configuration selects an already installed model; replace the model and dimension values with the ones you have verified:

```dotenv
WRITEUP_BACKEND=qdrant
QDRANT_URL=http://127.0.0.1:6333
QDRANT_COLLECTION=ctf-writeups
EMBEDDING_PROVIDER=ollama
EMBEDDING_BASE_URL=http://127.0.0.1:11434
EMBEDDING_MODEL=your-installed-embedding-model
EMBEDDING_DIMENSIONS=768
```

Load the file explicitly with Node:

```bash
node --env-file=.env dist/cli.js hub --port 3000
```

The Hub's existing OAuth or explicit anonymous-development setting is still required. With Docker, the optional overlay starts Qdrant with a persistent volume and connects the Hub to Ollama running on the host:

```bash
docker compose -f docker-compose.yml -f docker-compose.local-rag.yml up --build
```

Set `EMBEDDING_MODEL` and `EMBEDDING_DIMENSIONS` before starting. The overlay defaults the embedding endpoint to `http://host.docker.internal:11434`; override it if inference runs elsewhere. The Qdrant host port is bound to loopback. Use your deployment's private network and authentication settings when hosting services on separate machines.

## API embeddings

```dotenv
EMBEDDING_PROVIDER=openai-compatible
EMBEDDING_BASE_URL=https://your-inference-host.example/v1
EMBEDDING_MODEL=your-embedding-model
EMBEDDING_DIMENSIONS=768
EMBEDDING_API_KEY=your-embedding-key
```

This adapter calls `<EMBEDDING_BASE_URL>/embeddings` with floating-point output. It supports endpoints implementing that protocol, including local inference servers. Embedding keys and URLs are never taken from chat-provider settings. Requests have a deadline; failed requests propagate without a cloud fallback. API responses are validated for count, order, dimensions, finite numbers, and nonzero vectors. The configured dimension is validated against output; dimension reduction is not requested automatically.

Optional settings: `EMBEDDING_BATCH_SIZE` (default 16), `EMBEDDING_TIMEOUT_MS` (60000), `EMBEDDING_QUERY_PREFIX`, `EMBEDDING_DOCUMENT_PREFIX`, `QDRANT_TIMEOUT_MS` (30000), and `QDRANT_API_KEY`. Follow the selected model's required query/document prefix convention.

## Switching components

Changing the chat provider/model or moving Qdrant to another URL with the same data does not require embedding the corpus again. Changing the embedding model, dimensions, prefixes, or document representation requires a new index. Qdrant collections use a named vector derived from that identity and reject incompatible configurations even when vector dimensions happen to match. Existing collections are never deleted or silently rewritten.

`EMBEDDING_SPACE_ID` can pin a model revision or identify identical embedding spaces served through different protocols. It overrides the provider/model identity; use the same value only when weights, preprocessing, dimensions, and output semantics are compatible. Endpoint URLs and API keys are intentionally excluded from index identity. A mutable model tag that changes weights cannot be detected automatically; pin a model revision and change the space ID when updating it.

For a new storage implementation, implement `WriteupVectorStore` and compose it with an existing embedding provider. For a new embedding implementation, implement `EmbeddingProvider` and reuse the storage adapter. `createHub` also accepts any complete `WriteupRepository` through dependency injection, so custom deployments do not need a new UI or route implementation.

## Current scope and validation

This batch supports submitted writeups as one vector per writeup and preserves the full structured entry in Qdrant. Qdrant cosine scores are mapped from [-1, 1] to the Hub's [0, 1] similarity range; they are not calibrated probabilities or comparable across models/backends. Duplicate IDs are treated as immutable, matching the existing repository contract. Ollama input truncation is disabled; writeups exceeding a model's context limit fail explicitly. Incremental corpus import, chunking, hybrid search, reranking, and passage-level citations are subsequent work. The existing agent search response still contains summaries.

The generation counter is process-local, as in the existing repositories. Health responses also include an instance-scoped index revision, so restarting a Hub or changing its configured index invalidates existing client retrieval caches. This does not detect writes made directly to Qdrant or by another Hub process. Durable shared index revisions and workspace-scoped cache invalidation must precede multiple Hub instances. PostgreSQL RLS and cross-workspace isolation are not provided by this adapter.

Tests exercise validation and backend selection without paid calls. Set `QDRANT_TEST_URL` to a disposable local Qdrant service to enable the real-server suite:

```bash
QDRANT_TEST_URL=http://127.0.0.1:6333 npm test
```

The integration suite creates and deletes its own randomly named collection. It uses deterministic test vectors, so it verifies database behavior without downloading a model or measuring GPU inference. CI supplies Qdrant 1.18.0. Retrieval quality and latency still require evaluation on the actual corpus and lab hardware.
