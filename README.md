# GodpherHack

[![CI](https://github.com/AureliusNguyen/GodpherHack/actions/workflows/ci.yml/badge.svg)](https://github.com/AureliusNguyen/GodpherHack/actions/workflows/ci.yml)

A terminal agent for CTF investigation. You point it at a challenge directory; a model of your choice drives shell, file, Ghidra, and IDA tools until it has an answer. An optional Hub adds writeup retrieval and live team collaboration.

[![GodpherHack solving a reverse-engineering challenge](docs/assets/demo.gif)](docs/assets/demo.mp4)

In the recording above (30 seconds, [full-quality MP4](docs/assets/demo.mp4)), the agent is given one line, `solve @challenges/THJCC-Super-Baby-Rev`, and then:

1. lists the directory and identifies the binary as a 64-bit ELF,
2. runs `strings`, finds only a partial flag, and switches to disassembly,
3. notices the flag is built from four immediate quadwords in `main`,
4. writes a short Python decoder and prints `THJCC{BaBY_r3v3rs3_f0r_beggin3r}`.

## Quick start

Requires Node.js 22 or newer.

```bash
npm ci
npm run build
node dist/cli.js --challenge-dir challenges/my-challenge
```

Pick Anthropic, Google, Ollama, or a LiteLLM proxy in the provider picker. Keys come from `ANTHROPIC_API_KEY`, `GOOGLE_API_KEY`, or `LITELLM_API_KEY`, or from the masked prompt. Ollama uses `OLLAMA_BASE_URL` (default `http://localhost:11434`). OpenAI-compatible models are reached through the LiteLLM adapter; there is no direct OpenAI adapter.

## What is in the box

| Piece | What it does |
| --- | --- |
| Agent loop | Model calls tools, reads results, iterates. Cancellable mid-turn. |
| Built-in tools | `bash`, `read_file`, `write_file`, `list_files`, scoped to the challenge directory. |
| MCP tool packs | Ghidra and IDA Pro, connected lazily on first use and reconnected on failure. |
| Providers | Anthropic, Google, Ollama, LiteLLM behind one interface; switch with `/model` and `/provider`. |
| Hub | Writeup retrieval (memory, local files, Qdrant, or Pinecone), GitHub sign-in, live presence, Prometheus metrics. |
| Saved runs | Every investigation is written to disk with full tool outputs. |

### Team collaboration

Two GitHub-authenticated users on one Hub, running a local Ollama model. The status line shows who is online and what they are working on.

![Two users connected to the same Hub](docs/assets/live-collab.png)

### Observability

The Hub exports Prometheus metrics; `docker-compose.observability.yml` adds Prometheus and a provisioned Grafana dashboard.

![Grafana dashboard for the Hub](docs/assets/grafana.png)

## Measured Hub performance

Load tests use Locust against a single Hub process, with every request carrying a real JWT. The mix is 5 retrieval queries : 2 health checks : 1 writeup submission. These runs measure the Hub process itself; an external vector database adds its own latency. The agent is not benchmarked because solve time is dominated by the model.

### Realistic load: 50 to 400 users

Each simulated user waits 0.5 to 2 seconds between requests. Users step up by 50 every 30 seconds.

![Throughput and latency under a stepped ramp](docs/assets/hub-ramp.png)

| Metric | Result |
| --- | --- |
| Requests | 43,435 |
| Failures | 0 |
| Throughput at 400 users | ~320 requests/s |
| Median latency | 1 ms |
| p95 latency (steady state) | 1 to 2 ms |
| p99 by endpoint | 4 ms health, 5 ms retrieval, 12 ms submission |

Throughput follows the user count at every step and latency stays flat, so 400 users is below the saturation point.

### Saturation: zero wait time

To find the limit, users send requests back to back with no wait, 60 seconds per user count.

![Latency, throughput, and CPU under a zero-wait sweep](docs/assets/hub-saturation.png)

| Users | Requests/s | p50 | p95 | p99 | Failures |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 505 | 19 ms | 24 ms | 29 ms | 0 |
| 25 | 443 | 53 ms | 65 ms | 81 ms | 0 |
| 50 | 293 | 140 ms | 160 ms | 180 ms | 0 |
| 100 | 322 | 310 ms | 330 ms | 350 ms | 0 |
| 200 | 271 | 590 ms | 670 ms | 730 ms | 2 of 17,019 |
| 400 | 286 | 580 ms | 840 ms | 6.2 s | 0 |
| 800 | 282 | 630 ms | 870 ms | 6.3 s | 0 |

The bottom panel explains the curve: the Hub is a single Node.js process and holds one CPU core at 100% for the whole sweep. Throughput peaks near 500 requests/s and settles around 280; extra users only add queueing, which shows up as tail latency beyond 200 users. It degrades by slowing down, not by dropping requests. Scaling past this point means more replicas (see `deploy/k8s/`), not a faster single process.

Reproduce with `bench/run-ramp.sh` and `bench/run-hammer.sh`; see [bench/README.md](bench/README.md).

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

Set `GODPHERHACK_REDUCED_MOTION=1` for a stationary activity indicator. Ink's screen-reader mode is available through `INK_SCREEN_READER=true`.

## Saved investigations

Each investigation keeps one run ID across chat turns and is stored under `<challenge-directory>/.godpherhack/runs/<run-id>/`:

- `run.json`: lifecycle status and artifact count.
- `conversation.json`: conversation history, replaced atomically.
- `events.jsonl`: agent events.
- `artifacts/`: full tool outputs (the model and UI see bounded previews).

A finished chat turn is recorded as `completed`, not as a verified solve. Truncated model responses produce an explicit error.

## Hub and collaboration

```bash
node dist/cli.js hub --port 3000
node dist/cli.js auth login --hub http://localhost:3000
node dist/cli.js --hub http://localhost:3000 --challenge-dir challenges/my-challenge
```

- **Auth.** Set `JWT_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and `HUB_BASE_URL` for GitHub sign-in. The Hub refuses to start unauthenticated unless `ALLOW_ANONYMOUS_HUB=true`. Collaboration broadcasts are withheld until a connection authenticates.
- **Retrieval.** Set `WRITEUP_BACKEND` to `memory`, `local`, `qdrant`, or `pinecone`. Qdrant uses separately configured Ollama or OpenAI-compatible embeddings, so changing the chat model never rebuilds the index. See [retrieval configuration](docs/retrieval.md).
- **Hosting.** Teams can run the Hub on their own machine or cloud account. `HUB_BASE_URL` must match the GitHub OAuth callback at `<HUB_BASE_URL>/auth/github/callback`, and a reverse proxy must forward WebSocket upgrades. See [team hosting](docs/team-hosting.md).
- **Deployment.** `Dockerfile` and the compose files run the Hub locally; `deploy/k8s/` has manifests with an autoscaler and a hardened pod spec.

## Guides

| Guide | Covers |
| --- | --- |
| [Retrieval configuration](docs/retrieval.md) | Choosing a writeup backend and embedding model |
| [Team hosting](docs/team-hosting.md) | Running a Hub for a group, OAuth setup, planned workspace isolation |
| [Kubernetes](deploy/k8s/README.md) | Deploying the Hub to a cluster |
| [Observability](deploy/observability/README.md) | Prometheus and the Grafana dashboard |
| [Load tests](bench/README.md) | Reproducing the performance numbers |
| [Terminal UI](docs/terminal-ui.md) | How the terminal rendering works and how it is tested |

## Development

```bash
npm run lint
npm test
npm run build
node scripts/smoke-package.mjs
python3 scripts/smoke-terminal.py
```

The package smoke test installs the npm archive and launches its CLI. The terminal smoke test drives a fixture provider in real pseudo-terminals at 80x24 and 40x12 and covers long responses, tool output, cancellation, paste handling, and exit. Neither makes paid model calls. CI runs all of the above on Node.js 22.

## Current limits

- Tools run on the host. An isolated runner is planned.
- Saved conversations can be inspected but not yet resumed after a restart.
- Hub access is per-user, not per-team. PostgreSQL-backed workspaces are the next isolation milestone.
- Cancellation reaches Anthropic, Ollama, and LiteLLM requests; a Google request may finish in the background after its result is discarded.

Planned work is in [the implementation plan](docs/implementation-plan.md). Third-party notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
