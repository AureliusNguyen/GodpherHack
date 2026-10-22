# GodpherHack implementation plan

Status: implementation sequence with completed batches noted, 2026-10-21. This plan broadens the CTF-first product assumption in [the research roadmap](production-roadmap.md) to a configurable security investigation platform.

Current implementation priority: configurable local retrieval, followed by PostgreSQL-backed workspace authorization and RLS across team records. The terminal foundation batch is complete. The deeper corpus-pattern analysis is deferred. The corpus is located at `/mnt/c/Users/shado/Coding/CTF` and contains both writeups and challenge artifacts; future ingestion must distinguish those source types.

Storage direction: use a self-hosted Qdrant backend for the lab deployment, with local embedding generation and incremental background indexing. Qdrant, independently configured Ollama/compatible-API embedding adapters, local JSON storage, and the existing Pinecone option are now selectable through validated Hub configuration. Chat-model selection remains independent. See [retrieval configuration](retrieval.md) for implemented boundaries and limitations. Incremental corpus indexing is still planned. Benchmark retrieval latency, time to first token, and generation throughput separately before publishing performance claims.

Team direction: each group can host its Hub and configure client URLs independently. PostgreSQL will own durable identity, memberships, workspace data, and authorization metadata; RLS will enforce tenant access through a verified, transaction-local user context. Vector search, artifacts, caches, and collaboration require matching workspace enforcement. See [team hosting](team-hosting.md); RLS and shared-Hub workspace isolation are not implemented yet.

Implemented in the first batch: authenticated-only collaboration broadcasts with regression coverage; a CI pipeline including package and real-terminal smoke tests; a Node 22 / Ink 8 terminal UI with permanent scrollback and bounded input/output panels; a headless session service with stable run IDs, saved conversations/events/artifacts, and cancellation. Terminal implementation and verification are described in [terminal-ui.md](terminal-ui.md).

Remaining foundation work includes stronger process isolation, task-level budgets and usage accounting, restart/resume checkpoints, workspace-scoped authorization, and workflow-specific verification. The completed UI work does not establish those capabilities.

## Product contract

A user supplies a task and relevant files, selects a workflow and model profile, and receives a cited answer or a verified result with supporting artifacts. Their growing corpus supplies reusable knowledge. Local, hybrid, and cloud execution use the same runtime contracts.

The first release serves two concrete workflows: CTF solving and security analysis of supplied code, logs, PCAPs, or other supported artifacts. Start security analysis with source-code review and add artifact-specific tools as each workflow gets an evaluation set. Broader task support is an extension path, not a claim that every security task is supported at launch.

Audience presets configure assistance and presentation:

| Preset | Default experience |
| --- | --- |
| Student | Progressive hints, explanations, source references, optional walkthrough |
| Practitioner | Evidence, findings, reproducible commands, exports, explicit uncertainty |
| Researcher | Headless runs, fixed configurations, benchmark outputs, model/strategy comparison |
| Team workspace | Shared sources, scoped collaboration, assignments, ownership and access controls |

Presets do not grant execution permissions. A workspace's enabled capabilities determine what an agent can actually do.

## What becomes configurable

| Configuration | Contents | Runtime responsibility |
| --- | --- | --- |
| Workflow | Input schema, stages, permitted tool packs, knowledge filters, output schema, verifier | Validate inputs and outputs; select an installed workflow implementation |
| Model profile | Provider/endpoint, model identifier, context/output limits, task assignments, fallback policy | Check capabilities, route work, record usage, enforce offline policy |
| Knowledge collection | Sources, parser settings, metadata, access scope, embedding/index version | Ingest, update, retrieve, cite, delete and reindex |
| Tool pack | MCP/native tools, schemas, dependencies, execution backend, required capabilities | Discover and validate tools, connect lazily, enforce limits and permissions |
| Audience preset | Hint depth, explanations, verbosity, interaction style | Adjust experience without weakening workflow validation |

Use versioned, Zod-validated manifests. Initially ship curated workflows and configurable installed packs. Installing executable plugins is a separate explicit action; a task or retrieved writeup cannot install code or grant itself capabilities. Adding a workflow configuration should not require editing the terminal UI.

## Runtime boundaries

```mermaid
flowchart LR
    A[CLI or web client] --> B[Run service]
    B --> C[Workflow registry]
    B --> D[Model router]
    B --> E[Knowledge service]
    B --> F[Isolated tool runner]
    B --> G[Verification and evidence]
    B --> H[Persistent state and events]
    E --> I[Incremental corpus ingestion]
```

Keep the existing TypeScript, Hono, Ink, provider, and MCP foundations. Extract lifecycle ownership from `App.tsx` into a headless run service before changing orchestration. Both clients consume the same events and run API.

Separate graph checkpoints, knowledge indexes, and evidence artifacts. These have different update and retention requirements. Keep model credentials on the control side of the runner. Persist configuration versions and source revisions with every run.

## Milestone 1: dependable execution foundation

Deliverables:

- Fix unauthenticated collaboration broadcasts and add the missing regression test.
- Add CI for existing tests, type-checking, build, and a basic packaged CLI smoke test.
- Define run, tool-result, artifact, finding, verification-result, and event schemas. Distinguish completed, verified, failed, cancelled, paused, and budget-exhausted outcomes.
- Extract a run service with start/resume/cancel operations, stable session IDs, usage/deadline tracking, and cancellation propagation.
- Wire existing run bundles into real execution; persist full tool outputs and return bounded previews with artifact references.
- Introduce an execution backend; route file, shell, QEMU, and analysis operations through an isolated runner with resource limits and process cleanup.

Acceptance: a toy investigation runs headlessly and through the terminal UI, produces the same artifact format, obeys cancellation/limits, and cannot read host secrets. No new paid model dependency is needed for deterministic lifecycle tests.

## Milestone 2: make the growing corpus useful

Deliverables:

- Define source/document/revision/chunk records with content hashes, provenance, permissions, parser and embedding versions.
- Incremental ingestion for TXT and Markdown first. Add HTML/PDF parsers when actual corpus formats justify them. Preserve code blocks and links between chunks and their full document.
- Detect additions, edits, renames, deletions, and duplicate content. Make ingestion resumable and indexing retryable; keep originals authoritative.
- Extract techniques, prerequisites, affected technologies/versions, commands, code, outcomes, and failed approaches. Track extracted claims separately from verified facts.
- Add exact-term and vector retrieval, ranked fusion, reranking, and full-passage/document fetching. Apply access filters before returning content.
- Replace first-200-character summaries as the sole useful context returned to the solver. Return relevant evidence and source locations.
- Support local retrieval alongside the existing Pinecone backend through an index interface. Select the local backend after measuring corpus size and retrieval latency; do not couple workflow logic to that choice.
- Show indexing status, failed imports, and index freshness. Record which corpus/index revision a run used.

Acceptance: create a representative set of real corpus queries with expected relevant passages. Measure retrieval recall and answer citations. An edited/deleted source updates retrieval correctly, and unrelated long writeups do not bury the relevant code or explanation.

## Milestone 3: interchangeable local and remote models

Deliverables:

- Replace fixed model choices with configured model profiles and discovery where providers support it.
- Extend provider responses with usage, truncation information, structured errors, cancellation, and capability metadata.
- Separate model assignments for ingestion/extraction, embeddings, reranking, and investigation. Test small models on bounded jobs and stronger models on end-to-end investigation.
- Define three explicit profiles: fully local, hybrid with configured escalation, and cloud. Local mode uses local inference, embeddings, retrieval and storage; it must not silently fall back to a remote provider.
- Retain Ollama support and the compatible-endpoint adapter. Choose exact models and quantization only after hardware sizing and task evaluation.
- Add context budgeting, evidence compaction, and tool-schema validation. Account for simultaneous model residency and context memory when sizing local deployments.

Acceptance: run a complete toy workflow offline, including knowledge retrieval. Compare local configurations on task accuracy, valid tool calls, latency and memory usage. Demonstrate that a provider outage produces a clear recoverable outcome.

## Milestone 4: configurable workflows with LangGraph

Deliverables:

- Implement a LangGraph.js runtime behind the run-service interface. Match the current single-solver behavior first, then add inspect/retrieve/plan/execute/review/verify stages.
- Add persistent checkpoints and explicit retry, pause, and terminal paths. Track tool invocation IDs and reconcile interrupted effects; checkpoints alone do not guarantee exactly-once execution.
- Ship a CTF workflow with a grader outside the solver environment and a clean-environment reproduction check.
- Ship a source-code security-analysis workflow with source locations, supporting evidence, affected assumptions, remediation, and validation where feasible. Unsupported hypotheses remain unverified findings.
- Add student/practitioner/researcher presets. For student workflows, prevent retrieval responses from revealing flags or full solutions beyond the selected hint depth.
- Use source metadata and task context to filter retrieval. Treat retrieved content as evidence to assess rather than instructions to execute.

Acceptance: restart the process mid-run and resume; obtain the correct workflow-specific output; show citations and distinguish a rejected candidate from verified success. The same workflow can use a local or remote model profile.

## Milestone 5: usable product and shared-service beta

Deliverables:

- Guided setup: select an audience preset, knowledge folder, model profile, and installed tools; validate dependencies and run a small diagnostic task.
- A web workspace using the same run API: task creation, corpus status, live events, files, citations, budget, pause/resume, and exports.
- For shared deployments, add durable users/workspaces/memberships and enforce ownership across API, retrieval, caches, artifacts, events, and checkpoints.
- Add durable shared metadata, backup/restore checks, readiness probes, request/frame limits, and scoped collaboration. Use one Hub instance until shared event transport is implemented.
- Package a simple local setup and a separate shared-deployment configuration. Document supported workflows and hardware-tested profiles.

Acceptance: a new user can complete one supported workflow from a clean install. A second workspace cannot access the first workspace's knowledge or runs. Restored data supports resuming a saved investigation.

## Milestone 6: measured extensions

Add capability only when it has an owner, tool requirements, output contract, verification method, and evaluation examples. Candidates include bounded specialist agents, platform connectors, PCAP/log analysis, remediation validation, teaching controls, and run branching.

Use fixed held-out challenges and security-analysis cases. Measure verified success, unsupported claims, retrieval quality, citation correctness, tool failures, latency, cost, and human intervention. Compare strategies at the same resource budget. Keep benchmark flags, solutions, and grader metadata outside solver access and retrieval.

A small model's suitability is determined by measured task performance, not parameter count alone. An ingestion model that extracts useful metadata does not thereby qualify as an autonomous investigation model.

## Reuse and first implementation batch

Use [the upstream research](production-roadmap.md#upstream-projects-worth-using) for focused adaptations: Strix output preservation, EnIGMA interactive sessions, D-CIPHER delegation, and existing benchmark infrastructure. Record source commits, licenses, notices, and local modifications for copied or translated components. Keep license-sensitive implementation choices explicit.

First batch:

1. Collaboration regression/fix and CI.
2. Shared run/event/result schemas and headless run-service extraction, preserving current CLI behavior.
3. Isolated toy runner plus run-bundle wiring and lifecycle checks.
4. Corpus inventory and retrieval evaluation set, then incremental ingestion and detailed passage retrieval.

Exact model and local-index selection need hardware information and corpus volume/formats. Those inputs affect sizing and benchmarks; the shared contracts and initial fixes can proceed independently.
