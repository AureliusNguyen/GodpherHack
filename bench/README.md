# Hub load tests

Locust scenarios for the Hub API. They measure what can be compared between runs: retrieval, writeup submission, and the health endpoint under concurrent load. The agent itself is not benchmarked, because solve time is dominated by the model.

Results and charts from these scripts are in the [main README](../README.md#measured-hub-performance).

## Run

Start a Hub first (`node dist/cli.js hub`). Each script creates its own Python environment in `bench/.venv` on first use and writes to `bench/results/`, which is not committed.

| Script | What it does |
| --- | --- |
| `./bench/run.sh` | One flat run: 30 users for 60 seconds. |
| `./bench/run-ramp.sh` | Steps users up every 30 seconds with realistic wait times, then plots throughput and latency over time. |
| `./bench/run-saturation.sh` | Flat runs at 50, 100, 200, and 400 users, then plots latency against user count. |
| `./bench/run-hammer.sh` | Zero-wait runs at increasing user counts to find the point where latency bends. |
| `./bench/capture-hub-cpu.sh` | Run on the Hub host during a hammer sweep to record CPU, so the chart can show it alongside latency. |
| `./bench/test-ollama.sh` | Checks each Ollama endpoint the agent uses and reports the first one that fails. |

Settings are environment variables listed at the top of each script. The common ones:

```bash
HOST=http://my-hub:3000 ./bench/run-ramp.sh
RAMP_MAX=400 RAMP_STEP=50 ./bench/run-ramp.sh
```

## With auth enabled

A Hub with GitHub sign-in configured requires a token on every route except `/health`, `/auth/*`, and `/metrics`. Sign in once, then pass the token:

```bash
node dist/cli.js auth login
LOCUST_JWT=$(jq -r .token ~/.godpherhack/auth.json) ./bench/run-ramp.sh
```

## Traffic mix

| Task | Weight | Endpoint |
| --- | --- | --- |
| Writeup search | 5 | `POST /challenges/analyze` |
| Health check | 2 | `GET /health` |
| Solve submission | 1 | `POST /solves` |

Most real traffic is retrieval queries; health checks come from probes; writes are rare but heavier.
