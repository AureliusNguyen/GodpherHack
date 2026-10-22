# GodpherHack

A terminal workspace for CTF investigation, with model-driven tools, configurable writeup retrieval, and optional team collaboration. The broader security-analysis workflows are tracked in [the implementation plan](docs/implementation-plan.md).

## Run locally

Requires Node.js 22 or newer and npm.

```bash
npm ci
npm run build
node dist/cli.js --challenge-dir challenges/my-challenge
```

Choose Anthropic, Google, Ollama, or a LiteLLM proxy in the provider picker. API keys can be supplied through `ANTHROPIC_API_KEY`, `GOOGLE_API_KEY`, or `LITELLM_API_KEY`, or entered in the masked prompt. Ollama uses `OLLAMA_BASE_URL`, defaulting to `http://localhost:11434`. The direct OpenAI adapter is not implemented; compatible models are available through the proxy adapter.

The terminal keeps completed messages in native scrollback while updating a bounded composer and activity area. Long responses remain readable without redrawing the conversation. Long pastes preserve their content in a horizontal input viewport; cursor movement and deletion operate on Unicode graphemes.

## Commands and shortcuts

| Command | Action |
| --- | --- |
| `/help` | List commands |
| `/model` | Choose a model |
| `/model <id>` | Use a model ID supported by the selected endpoint |
| `/provider` | Change provider |
| `/new` | Start a new investigation without deleting saved runs |
| `/session` | Show the saved conversation and artifact directory |
| `/exit` | Exit |
| Escape | Stop the current generation or close the current panel |
| Ctrl+C | Stop the current investigation; press twice to exit |
| Ctrl+O | Inspect the last tool output |
| Up / Down | Recall prompts, navigate choices, or scroll tool output |
| Page Up / Down | Page through tool output |
| Ctrl+A / E | Move to the beginning or end of the input |
| Ctrl+U / K / W | Delete before the cursor, after the cursor, or the previous word |

Set `GODPHERHACK_REDUCED_MOTION=1` to replace the activity animation with a stationary indicator. Ink's screen-reader mode is available through `INK_SCREEN_READER=true`.

## Saved investigations

Each investigation has a stable run ID across chat turns. The existing run-bundle format is used under `<challenge-directory>/.godpherhack/runs/<run-id>/`:

- `run.json` records lifecycle status and artifact count.
- `conversation.json` stores conversation history through atomic file replacement.
- `events.jsonl` records agent events.
- `artifacts/` preserves full tool outputs while the model and UI receive bounded previews.

A completed chat turn is recorded as `completed`, not as a verified solve. Truncated model responses produce an explicit error. Saved conversations are available for inspection; restarting and automatically resuming an investigation is a later checkpointing milestone.

Built-in execution currently runs on the host. The isolated runner is still planned. API-request cancellation is propagated to Anthropic, Ollama, and LiteLLM; the legacy Google SDK request may finish in the background after its result is discarded. Some analysis tools finish their current operation before cancellation takes effect.

## Hub and collaboration

```bash
node dist/cli.js hub --port 3000
node dist/cli.js auth login --hub http://localhost:3000
```

Configure `JWT_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and `HUB_BASE_URL` for GitHub authentication. `ALLOW_ANONYMOUS_HUB=true` explicitly enables anonymous development mode.

The Hub supports challenge analysis/retrieval, writeup submission/deletion, health, metrics, and live collaboration. Collaboration broadcasts are withheld until a connection authenticates. Separate team/workspace authorization remains a planned change.

Select `WRITEUP_BACKEND=memory`, `local`, `qdrant`, or `pinecone` on the Hub. Qdrant uses independently configured Ollama or compatible-API embeddings. Changing the CLI chat model does not change or rebuild the knowledge index. Without an explicit backend, the legacy behavior remains: a Pinecone key selects Pinecone; otherwise storage is in memory. See [retrieval configuration](docs/retrieval.md) for local setup, API endpoints, and embedding compatibility.

Teams can host the Hub on their own machine or cloud account. Configure `HUB_BASE_URL=https://hub.example.com` on both the server and clients, or pass `--hub` to the CLI:

```bash
node dist/cli.js auth login --hub https://hub.example.com
node dist/cli.js --hub https://hub.example.com --challenge-dir challenges/my-challenge
```

The server URL must match the GitHub OAuth callback at `<HUB_BASE_URL>/auth/github/callback`; a reverse proxy must forward WebSocket upgrades. Authentication, retrieval, submission, and collaboration use the selected endpoint. Tokens and retrieval caches are scoped to that Hub; cached retrieval is also scoped to the signed-in session. PostgreSQL-backed workspaces and RLS are the next team-isolation milestone, described in [team hosting](docs/team-hosting.md). They are not implemented yet.

Ghidra and IDA integrate through MCP. Their tool packs connect lazily when invoked. Prompt files in `prompts/` define the agent instructions and tool-specific guidance.

## Development and validation

```bash
npm run lint
npm test
npm run build
node scripts/smoke-package.mjs
python3 scripts/smoke-terminal.py
```

The package smoke test extracts the npm archive, checks its contents, and launches its CLI with installed dependencies. The terminal smoke test uses a deterministic fixture provider in real pseudo-terminals at 80×24 and 40×12; it covers long responses, tool output, cancellation, paste handling, and exit, and rejects full-screen clearing or repeated completed output. Neither test makes paid model calls.

CI runs these checks on Node.js 22. Docker and Kubernetes configuration are under the repository root and `deploy/`; they were not deployed as part of the UI changes. Terminal input adaptation details and retained license notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
