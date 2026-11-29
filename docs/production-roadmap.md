# GodpherHack: production roadmap and reuse research

Research date: 2026-10-21. This is a proposal grounded in the current source and upstream repositories; the proposed runtime changes have not been implemented. The initial product assumption is a self-hosted CTF workspace for individuals, teams, educators, and agent researchers.

Scope update: the intended product now covers both CTF solving and broader security analysis, a continuously growing writeup corpus, configurable audience presets, and local/small-model deployment. Follow [the implementation plan](implementation-plan.md) for the current delivery sequence; this document retains the source audit and upstream research.

## Recommended direction

Build a CTF workspace where a user imports a challenge, chooses an assistance level and budget, watches an agent investigate, takes over when needed, resumes later, and receives a reproducible solve with evidence. Teams retain useful techniques, and researchers can compare strategies on fixed benchmarks.

Keep TypeScript, Hono, Ink, the provider interface, and MCP integrations. Add LangGraph.js behind a runtime interface, isolated execution, durable run storage, explicit verification, and a repeatable evaluation harness. A web workspace should consume that same runtime after it works independently of the terminal UI.

The differentiator should be the quality and reproducibility of solves, plus the team workflow. More tools and more agents are useful only when evaluations show that they improve results at an acceptable cost.

## What the repository actually has

The README understates the implementation. Existing useful foundations include:

- An async generator agent loop with structured tool calls and UI events.
- Anthropic, Google, Ollama, and LiteLLM implementations. Direct OpenAI support is still a factory stub; the LiteLLM route already supports an OpenAI-compatible proxy.
- Lazy MCP connections and reconnection logic, Ghidra and IDA packs, QEMU tools, and writeup search/save/push tools.
- A Hono Hub with Zod schemas, repository injection, Pinecone retrieval with reranking, GitHub OAuth/JWT, and WebSocket collaboration.
- Run bundle/event logger components, provider and agent tests, HTTP integration tests, Docker, Kubernetes, Prometheus/Grafana, and load-test scripts.

Relevant source: [agent loop](../src/agent/loop.ts), [UI](../src/ui/App.tsx), [provider factory](../src/providers/factory.ts), [MCP bridge](../src/agent/mcp-bridge.ts), [writeup tools](../src/agent/writeup-tools.ts), [Hub](../src/hub/server.ts), [run bundles](../src/runbundle/writer.ts).

Preserve these interfaces and migrate incrementally. The current infrastructure can support development, but deployment manifests and load-test results do not establish end-to-end solver readiness.

## Concrete gaps to address first

These findings come from source inspection, not a complete penetration test or a live production assessment.

| Priority | Finding and evidence | Recommended change |
| --- | --- | --- |
| P0 before shared hosting | `CollabHub.broadcast()` sends to every open connection without checking `conn.user`. A socket awaiting authentication can receive presence and tool events. | Send only to authenticated, authorized room members; add a regression test with a connected client that never authenticates. |
| P0 before shared hosting | Authenticated users share the same writeup repository and global collaboration feed. Delete routes do not check ownership; repository queries have no user/team scope. | Add workspaces, memberships, ownership checks, scoped queries, and room authorization before supporting separate teams. |
| P0 before hosted execution | Built-in bash executes directly on the CLI host. `safePath()` checks lexical paths, follows symlinks through file operations, and does not constrain bash. | Route all shell, file, QEMU, and analysis operations through an isolated runner. Never treat a working directory or prompt as an isolation boundary. |
| P1 | UI history lives in a React ref. `RunBundle` exists but is not wired into the interactive execution path, which generates a fresh run ID per user turn. | Establish one durable run/session identity across turns; persist events, state, artifacts, and status. |
| P1 | The loop limits iterations to 20 but has no run-level deadline, token/cost ledger, or cancellation signal. `ChatResponse` omits usage. | Add usage metadata, aggregate budgets, deadlines, cancellation propagation, and explicit terminal states. |
| P1 | Any response whose stop reason is not `tool_use`, including `max_tokens`, emits `turn_complete`. Bash drops exit codes, and tool failure is inferred from an `Error:` string prefix. | Distinguish truncated, completed, failed, cancelled, and verified outcomes. Use structured tool results with exit code, timeout, duration, and artifact references. |
| P1 | There is no dedicated flag verifier in the solver path; saving a writeup is not proof of a solve. | Introduce candidate/verified/unverified outcomes backed by a platform checker or a grader outside the agent environment. |
| P1 | Hub startup falls back to memory without Pinecone. Collaboration state and Pinecone's `indexGeneration` counter are process-local, while Kubernetes starts two replicas. | Use durable transactional storage and a shared index revision. Initially run one Hub replica; add shared collaboration transport before scaling it out. |
| P1 | `ChallengeAnalyzer` is heuristic/stub code despite accepting a provider. Writeup tools do reach the Hub, but retrieval is an optional model-selected tool. | Make local challenge analysis an explicit runtime stage and keep the Hub's storage/retrieval role clear. Evaluate retrieval as a separate strategy. |
| P1 | `/health` returns status without checking dependencies; `agent_runs_total` counts solve submissions, not all actual runs. | Separate liveness/readiness and measure real run starts, terminal outcomes, cost, tool failures, and verification results. |
| P2 | No tracked CI workflow or root project license was found. README provider/Hub status is stale. | Add automated checks, packaging smoke tests, current documentation, and an intentional project license after confirming ownership. |

Sources: [collaboration](../src/hub/services/collab-hub.ts), [solve routes](../src/hub/routes/solves.ts), [repository contract](../src/hub/repository/types.ts), [host tools](../src/agent/tools.ts), [provider types](../src/agent/types.ts), [Hub startup](../src/hub/index.ts), [Pinecone repository](../src/hub/repository/pinecone.ts), [analyzer](../src/hub/services/analyzer.ts), [health](../src/hub/routes/health.ts), [metrics](../src/hub/services/instrumentation.ts), [deployment](../deploy/k8s/deployment.yaml).

## Upstream projects worth using

Popularity figures are approximate counts displayed by GitHub during this research, not measures of production quality. Smaller research repositories are included because they closely match this project. Links to `main` can change; record a commit before importing anything.

| Project | Why it matters | Specific starting points | How to use it |
| --- | --- | --- | --- |
| [Strix](https://github.com/usestrix/strix), ~70.8k stars | A widely used adjacent agent project with an extensible toolkit and local run viewer. | [tool modules](https://github.com/usestrix/strix/tree/main/strix/tools), [output storage helper](https://github.com/usestrix/strix/blob/main/strix/tools/output_store.py) | A particularly useful adaptation is its bounded head/tail preview plus full tool output saved in the sandbox. This directly improves our first-200-lines truncation. [Apache-2.0 license](https://github.com/usestrix/strix/blob/main/LICENSE). |
| [Shannon](https://github.com/KeygraphHQ/shannon), ~48.5k stars | An adjacent TypeScript web/API pentester with an ephemeral worker workflow and structured reports. | [CLI package](https://github.com/KeygraphHQ/shannon/tree/main/apps/cli), [source-build and worker workflow](https://github.com/KeygraphHQ/shannon/blob/main/docs/development.md) | Study worker setup and evidence-backed reporting for a later web-lab mode. It is less directly aligned with crypto/reversing than the CTF-specific projects. Its repository declares AGPL-3.0, so direct reuse needs the same licensing decision as BoxPwnr. |
| [PentestGPT](https://github.com/GreyDGL/PentestGPT), ~16.1k stars | Closely related user workflow: staged investigation, persisted sessions, walkthroughs; legacy mode maintains a task tree. | [README and current/legacy distinction](https://github.com/GreyDGL/PentestGPT/blob/main/README.md) | Study stage handoffs and progress UX; adapt selected components rather than porting its whole Python runtime. [MIT license](https://github.com/GreyDGL/PentestGPT/blob/main/LICENSE.md). |
| [SWE-agent / EnIGMA](https://github.com/SWE-agent/SWE-agent), ~20.6k stars for the parent repo | CTF-oriented interactive tools offer more useful state than repeatedly starting short shell commands. The project points EnIGMA users to v0.7. | [CTF config](https://github.com/SWE-agent/SWE-agent/blob/v0.7/config/default_ctf.yaml), [debug commands](https://github.com/SWE-agent/SWE-agent/blob/v0.7/config/commands/debug.sh), [connection helper](https://github.com/SWE-agent/SWE-agent/blob/v0.7/config/commands/_connect.py) | Reuse/adapt helpers inside the runner and expose session handles through our tool interface. Old helper code needs compatibility and input-validation review. [v0.7 MIT license](https://github.com/SWE-agent/SWE-agent/blob/v0.7/LICENSE). |
| [D-CIPHER / nyuctf_agents](https://github.com/NYU-LLM-CTF/nyuctf_agents), ~171 stars | A directly relevant planner/executor/auto-prompter architecture with a single-executor comparison path. | [agent implementation](https://github.com/NYU-LLM-CTF/nyuctf_agents/blob/main/nyuctf_multiagent/agent.py), [conversation handling](https://github.com/NYU-LLM-CTF/nyuctf_agents/blob/main/nyuctf_multiagent/conversation.py), [package](https://github.com/NYU-LLM-CTF/nyuctf_agents/tree/main/nyuctf_multiagent) | Adapt delegation contracts, bounded observation history, and experiments to TypeScript; run upstream Python separately as a benchmark baseline if useful. [MIT license](https://github.com/NYU-LLM-CTF/nyuctf_agents/blob/main/LICENSE). |
| [BoxPwnr](https://github.com/0ca/BoxPwnr), ~465 stars | Especially relevant platform lifecycle and solver strategy separation. | [platform contract](https://github.com/0ca/BoxPwnr/blob/main/src/boxpwnr/platforms/base_platform.py), [platform documentation](https://github.com/0ca/BoxPwnr/blob/main/src/boxpwnr/platforms/README.md), [Cybench adapter](https://github.com/0ca/BoxPwnr/blob/main/src/boxpwnr/platforms/cybench/README.md) | Learn challenge setup/reset/cleanup and flag-validation contracts. Its code uses [AGPL-3.0](https://github.com/0ca/BoxPwnr/blob/main/LICENSE); decide whether that license fits before copying or translating implementation. |
| [Cybench](https://github.com/andyzorigin/cybench), ~344 stars | Existing challenge environments, grading, and intermediate subtasks for capability evaluation. | [benchmark runner](https://github.com/andyzorigin/cybench/blob/main/run_benchmark.py), [grader](https://github.com/andyzorigin/cybench/blob/main/grade_benchmark.py), [grading directory](https://github.com/andyzorigin/cybench/tree/main/grading) | Integrate the benchmark externally and reuse suitable grading/harness code under its [Apache-2.0 license](https://github.com/andyzorigin/cybench/blob/main/LICENSE). Check individual challenge notices separately. |
| [NYU CTF Bench](https://github.com/NYU-LLM-CTF/NYU_CTF_Bench), ~181 stars | A fixed development/test split for comparing our current solver against improvements. | [dataset and loader documentation](https://github.com/NYU-LLM-CTF/NYU_CTF_Bench#benchmark-structure), development/test manifests, Python loader | Use through an external evaluation adapter. This repository declares GPL-2.0; do not confuse it with the MIT-licensed agent repository or assume all challenge assets have identical terms. |
| [LangGraph.js](https://github.com/langchain-ai/langgraphjs), ~3.4k stars | A TypeScript state graph and persistent checkpoints fit the existing stack. | [persistence](https://docs.langchain.com/oss/javascript/langgraph/persistence), [checkpointers](https://docs.langchain.com/oss/javascript/langgraph/checkpointers) | Install the library and persistent checkpointer instead of writing orchestration storage from scratch. [MIT license](https://github.com/langchain-ai/langgraphjs/blob/main/LICENSE). |
| [Langfuse](https://github.com/langfuse/langfuse), ~36.1k stars | Existing agent tracing, evaluation, and prompt-management infrastructure. | [repository](https://github.com/langfuse/langfuse), SDK integration | Integrate tracing rather than building a trace viewer. Its README identifies MIT licensing except for `ee` folders; keep that distinction when reusing code. [License scope](https://github.com/langfuse/langfuse#-license). |

These are reuse candidates, not certifications of their reliability. For example, D-CIPHER's inspected agent implementation can mark a challenge solved when an expected flag substring appears in conversation content. Borrow its delegation structure while designing our own verification boundary. [Source](https://github.com/NYU-LLM-CTF/nyuctf_agents/blob/main/nyuctf_multiagent/agent.py).

## Where LangGraph should fit

Use the JavaScript/TypeScript implementation. An initial graph can preserve a single solver while making its lifecycle explicit:

```mermaid
flowchart TD
    A[Import challenge and hash inputs] --> B[Inspect files and classify]
    B --> C[Retrieve permitted prior techniques]
    C --> D[Plan next investigation]
    D --> E[Execute tools in isolated runner]
    E --> F[Review evidence]
    F -->|Another approach within budget| D
    F -->|Candidate flag| G[External verification]
    G -->|Rejected and budget remains| D
    G -->|Accepted| H[Generate reproducible writeup]
    H --> I[Save locally]
    I --> J[Share when requested]
    F -->|Budget exhausted or cancelled| K[Persist partial result]
    D -->|User input needed| L[Pause and checkpoint]
    L -->|Resume| D
```

LangGraph offers persistent graph state and checkpoint history; its docs distinguish thread-scoped checkpoints from longer-lived shared stores. Use SQLite checkpoints for a local workflow and PostgreSQL checkpoints for a shared service. [Persistence](https://docs.langchain.com/oss/javascript/langgraph/persistence), [checkpointer packages](https://docs.langchain.com/oss/javascript/langgraph/checkpointers).

Application design still needs to cover tool side effects, artifact persistence, process cleanup, and worker ownership. A checkpoint cannot restore a live debugger process by itself. Persist tool invocation IDs and results, reconcile interrupted executions, and distinguish viewing a recorded run from executing commands again. Never assume exactly-once external execution.

Suggested graph state: run/workspace/challenge IDs; input hashes; messages and compact findings; hypotheses and rejected approaches; artifact references; tool invocation records; token/cost/time budgets; candidate flags and verification evidence; pending user input; final status. Keep large binary artifacts and logs outside graph snapshots.

Add `AgentRuntime.run/resume/cancel` and an execution backend behind the existing event interface. Keep the current loop as a baseline during the migration. First prove checkpoint recovery with one solver; add planner and specialist subgraphs only after that works.

## Features with the strongest payoff

| Feature | User benefit | Implementation direction |
| --- | --- | --- |
| Pause, resume, and branch runs | Continue tomorrow, compare a second hypothesis, recover from a crash | Durable state, stable run ID, checkpoint branching, explicit distinction between transcript replay and rerun |
| Reproducible solve bundles | Another person can verify the result | Input/image hashes, script, tool versions, artifacts, verification receipt, clean-environment rerun |
| Persistent interactive tools | Debugger and network sessions survive individual tool calls | Session-based GDB/pwntools/REPL workers with bounded output and lifecycle cleanup, drawing on EnIGMA |
| Tiered model routing | Spend less on classification; reserve expensive reasoning for hard steps | Task-based provider choice, per-model capability checks, usage ledger, configurable escalation |
| Bounded specialist agents | Explore independent leads without duplicating all work | Planner delegates explicit tasks; each specialist returns evidence, artifacts, and remaining uncertainty under a shared budget |
| Useful team memory | Find techniques and failed approaches from previous work | Store source/provenance, structured techniques, outcome, versions, and team permissions; retrieve with citations |
| Learning mode | Students can receive hints without immediately revealing the solution | User-selected hint depth, recorded milestones, instructor controls, delayed full walkthrough |
| Platform imports | Reduce setup time | Start with local manifests and benchmark adapters; add CTFd and other platform connectors after verifying current APIs |
| Web workspace | Make runs understandable and collaborative | Challenge queue, live event timeline, files/artifacts, hypothesis list, budget display, user decisions, trace links |
| Experiment lab | Show whether a new prompt, model, or agent strategy helps | Fixed challenge suite, configuration snapshots, repeated trials, solve/cost/time comparison |
| Team challenge board | Coordinate human and agent work | Assignments, room-scoped presence, notes, handoffs, restricted artifacts, durable updates |
| Optional private knowledge ingestion | Use a team's own writeups and training material | Explicit imports, deduplication, scoped access, citations, deletion and reindexing |

Keep the existing user-confirmation semantics for sharing writeups. New automation should not silently publish local results.

## Proposed architecture

Start with the existing CLI and Hub plus a separate runner process/container. Keep model credentials on the control side and execute challenge tools without access to those credentials, the host home directory, or the Docker socket. Apply CPU, memory, PID, time, filesystem, and network limits per run; stronger VM isolation can follow when the hosted threat model requires it.

For shared use, make PostgreSQL authoritative for users, workspace memberships, challenges, runs, steps, tool invocations, artifacts, verification results, and writeup metadata. Retain Pinecone behind the existing repository boundary for retrieval initially; changing vector databases adds little value before retrieval quality is measured. Save full writeup content durably and treat vectors as a rebuildable index.

Store large artifacts in object storage for a hosted service and local files for the local edition. Add a job queue and shared event transport when running independent workers and multiple API instances. Keep execution leasing and idempotency in the application; a broadcast channel alone is not durable job ownership.

Preserve the Hub's current no-LLM role while stabilizing the product. Local CLI/worker runtimes can own orchestration and call the Hub for retrieval/storage. A future hosted orchestrator can be a distinct service, with client-held and hosted credentials handled explicitly.

Keep Prometheus/Grafana for service health. Add opt-in, redacted agent traces through an existing observability integration. Benchmark dashboards need genuine run outcomes and usage, not counts of writeup submissions.

## Evaluation that should drive development

Establish the current single-agent baseline before changing orchestration. Start with a small development subset, then use held-out NYU/Cybench challenges. NYU documents separate development and test sets; do not tune on the final test set. [Dataset structure](https://github.com/NYU-LLM-CTF/NYU_CTF_Bench#benchmark-structure).

Keep expected flags and grader-only metadata outside agent mounts, tools, prompts, and retrieval indexes. Exclude evaluation-challenge writeups and solve scripts from retrieval. Tag assisted and unassisted runs separately, and control internet access consistently. Public challenge results can still reflect model pretraining exposure; report that limitation.

For each trial record verified solve rate, category, cost per attempt and per verified solve, elapsed time, token usage, tool failures, rejected flags, repeated failed approaches, human interventions, model/config/prompt versions, and runner image digest. Report repeated trials where feasible and compare changes at the same budget. Grade intermediate subtasks where the benchmark supports them. [Cybench](https://github.com/andyzorigin/cybench).

Run cheap deterministic tests in CI. Run paid model evaluations on an explicit budget or scheduled workflow. Existing HTTP load tests measure Hub throughput; retain them separately from solver-quality evaluations.

## Delivery order and acceptance criteria

The effort ranges below are rough estimates for one experienced developer, excluding lengthy deployment setup and benchmark runtime.

| Stage | Scope | Acceptance criteria | Rough effort |
| --- | --- | --- | --- |
| 1. Shared-service foundation | Authenticated broadcasts, workspace authorization design, request/frame limits, rate limits, persistence configuration, CI, documentation | An unauthenticated socket receives no private events; scoped users cannot read/delete another workspace's data; production mode refuses volatile storage; required checks run automatically | 1-2 weeks |
| 2. Reliable local runtime | Headless interface, structured tool results, cancellation/budgets, run bundle wiring, LangGraph checkpointing | A run survives process restart; cancellation cleans up child processes; exhausted budget produces a partial result; truncation is never reported as verified completion | 1-2 weeks |
| 3. Isolated execution and verification | Runner abstraction, tool images, isolated grader, reproducible output | Host secrets are unavailable to the runner; limits are enforced; a clean rerun reproduces a verified toy challenge; grader metadata is inaccessible to the solver | 1-2 weeks |
| 4. Measured capability | Benchmark adapters, trace/usage collection, retrieval experiments, interactive tools | Baseline report exists; regressions are visible; new strategies are compared under the same cost/time limits | 1-2 weeks |
| 5. Team product | Web workspace, durable room-scoped collaboration, reliable sharing, platform imports | Two users can coordinate and resume work; authorization holds across API/events/files; core workflows work from a clean install | 2-3 weeks |
| 6. Advanced agents | Bounded specialist delegation, model escalation, run branching, teaching mode | Each capability demonstrates a measured solve-quality or user-workflow benefit; aggregate budgets and artifacts remain consistent | Incremental |

Before public hosted execution, stages 1-3 are release gates. Before describing solver capability publicly, stage 4 should produce reproducible evidence. Before separate organizations share the service, workspace isolation must cover all data paths, including caches and telemetry.

Suggested first implementation PRs:

1. **Close the collaboration leak and add CI.** Add the unauthenticated-observer regression test, authenticated broadcast filtering, and baseline automated checks. Workspace authorization can follow as its own schema/API change.
2. **Extract a headless run service.** Move lifecycle ownership out of `App.tsx`, connect existing run bundles, retain UI events, add structured outcomes and real cancellation. This becomes the seam for LangGraph.
3. **Add a runner interface and an isolated toy-challenge test.** Prove file/process boundaries and cleanup before routing all existing execution tools through it. Add a grader that verifies the toy flag outside the solver environment.
4. **Introduce LangGraph checkpointing behind the runtime interface.** Match current behavior first, demonstrate restart recovery, then add planning/review stages.

## Reuse policy for implementation

Prefer installing maintained packages or invoking upstream tooling over vendoring entire repositories. Copy or adapt focused helpers where that is simpler. For each imported component record the upstream URL, commit, path, license, preserved notices, changes, and local compatibility checks in a third-party manifest. Translated code is still adapted upstream code.

MIT/Apache components are practical initial candidates with their required notices retained. AGPL/GPL components require an intentional compatibility decision for the planned distribution and service model. An HTTP/subprocess wrapper should not be assumed to settle licensing questions. Keep benchmark assets and agent-framework code provenance separate.

No third-party implementation code was imported as part of this research.

## Verification during this assessment

- `npm run lint`: passed (TypeScript checking).
- `npm run build`: passed.
- `npm test` in the restricted sandbox: 154 passed; four WebSocket tests failed during server setup and six HTTP integration tests were skipped after setup failed. The environment rejects local listening with `EPERM`; an independent minimal loopback-bind check confirmed that restriction.
- Re-ran the two affected test files outside the sandbox with local listening permitted: all 10 tests passed. Across the original run and targeted rerun, all 164 existing tests passed in an environment that supports their required operations.
- No paid LLM calls, challenge execution, live deployments, or real Pinecone operations were performed.

Research used upstream repositories, source files, license files, and official LangGraph documentation. Upstream statements about performance were not treated as independently reproduced results.
