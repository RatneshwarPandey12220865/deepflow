<div align="center">

# ⚡ DeepFlow

### An AI-native workflow builder: drag nodes, describe them in English, watch them run

**Zapier/n8n-style automation where LLM calls, tool-using agents, RAG and human approval are first-class nodes, not plugins.**

[![CI](https://github.com/RatneshwarPandey12220865/deepflow/actions/workflows/ci.yml/badge.svg)](https://github.com/RatneshwarPandey12220865/deepflow/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-14-000000?logo=nextdotjs&logoColor=white)
![React Flow](https://img.shields.io/badge/React_Flow-11-FF0072)
![Express](https://img.shields.io/badge/Express-4-000000?logo=express&logoColor=white)
![BullMQ](https://img.shields.io/badge/BullMQ-Redis-DC382D?logo=redis&logoColor=white)
![Postgres](https://img.shields.io/badge/Postgres-pgvector-4169E1?logo=postgresql&logoColor=white)
![DeepSeek](https://img.shields.io/badge/LLM-DeepSeek_%2B_Gemini_fallback-4D6BFE)

[Architecture](#-architecture) · [Node types](#-node-types) · [Quick start](#-quick-start) · [Engineering decisions](#-engineering-decisions) · [Tests](#-tests)

</div>

---

## 🎯 What it does

| | |
|---|---|
| 🧩 **Visual canvas** | Drag, drop and wire nine node types on a React Flow canvas; the graph is saved as a JSON DAG. |
| 🗣️ **Copilot: text → workflow** | Describe an automation in plain English. DeepSeek drafts the whole graph via function calling, it is validated, and it lands on the canvas for you to review before anything is saved. |
| 🤖 **LLM + agent nodes** | `llm` nodes call DeepSeek with automatic **Gemini Flash fallback**; `agent` nodes run a ReAct tool-calling loop (`http_request`, `search_knowledge_base`). |
| 📚 **RAG built in** | `embed` chunks and stores text in **pgvector**; `retrieve` runs cosine-similarity search, so a workflow can ground its own LLM calls. |
| 🙋 **Human-in-the-loop** | `human_review` pauses an execution until someone approves, rejects or **edits** the payload. |
| 📈 **Live execution trace** | Per-node status, latency, provider and token usage, with inline approve/reject buttons. |
| 🔁 **Resilient execution** | One BullMQ job per node, exponential-backoff retries, a dead-letter set, and delays scheduled as delayed jobs, not sleeps. |
| 🛡️ **Graphs validated before they run** | Cycles, dangling edges, duplicate keys, unlabeled condition branches and missing triggers are rejected at save time with readable messages. |

## 🏗️ Architecture

```mermaid
flowchart LR
    subgraph UI["Next.js + React Flow"]
        Canvas["Canvas<br/>(drag & wire nodes)"]
        Copilot["Copilot panel<br/>(English → graph)"]
        Trace["Execution trace<br/>(polls every 2s)"]
    end

    subgraph API["Express API (TypeScript)"]
        Routes["/api/workflows<br/>/api/executions"]
        Validate["zod schema +<br/>DAG validation"]
        Orch["Orchestrator"]
    end

    subgraph Workers["BullMQ worker"]
        Exec["Node executors"]
    end

    LLM["DeepSeek<br/>(Gemini fallback)"]
    PG[("Postgres<br/>+ pgvector")]
    Redis[("Redis<br/>queue")]

    Canvas -->|save JSON DAG| Routes
    Copilot -->|prompt| Routes
    Routes --> Validate --> PG
    Routes -->|trigger| Orch -->|enqueue node| Redis
    Redis --> Exec
    Exec -->|llm / agent| LLM
    Exec -->|embed / retrieve| PG
    Exec -->|log + enqueue next| Orch
    Trace -->|GET execution| Routes
```

<details>
<summary><b>🔍 How one execution flows, step by step</b></summary>

1. The canvas exports nodes and edges as JSON; `POST`/`PUT /api/workflows` validates the shape **and** the graph structure, then stores it (`WorkflowNode` / `WorkflowEdge`).
2. `POST /api/workflows/:id/trigger` creates an `Execution` and enqueues the trigger node on the `workflow-nodes` queue.
3. The worker takes one node per job, runs it through [`executors.ts`](backend/src/nodes/executors.ts), writes status, output, provider, tokens and latency to `NodeExecutionLog`, and enqueues whatever the edges point to next (following the `true`/`false` branch for conditions).
4. A `human_review` node marks itself `awaiting_approval` and stops. `POST /api/executions/:executionId/nodes/:nodeKey/approve` (or `/reject`) resumes or halts that branch.
5. Failed jobs retry with exponential backoff; jobs that exhaust retries land in BullMQ's failed set, which acts as the dead-letter queue.
6. The trace panel polls `GET /api/workflows/:id/executions/:executionId` and renders each node's status live.

</details>

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant C as Copilot API
    participant D as DeepSeek
    participant V as Validator
    U->>C: "When a support email arrives, summarise it,<br/>ask me to approve, then post to Slack"
    C->>D: system prompt + emit_workflow tool
    D-->>C: tool call: { nodes, edges }
    C->>V: zod shape + DAG checks
    alt graph is valid
        V-->>U: draft loaded on canvas (not saved yet)
    else cycle / dangling edge / no trigger
        V-->>U: 422 with the exact problem
    end
```

## 🧱 Node types

| Type | What it does |
|---|---|
| `trigger` | Entry point (exactly one per workflow). Its output is the payload sent to `POST /:id/trigger`. |
| `condition` | Evaluates `left <op> right` after template resolution and follows the `true` or `false` edge. Operators: `eq`, `neq`, `contains`, `gt`, `lt`, `gte`, `lte`, `exists`. |
| `action` | Makes an HTTP request. |
| `delay` | Waits `durationMs`, scheduled as a delayed BullMQ job rather than a blocking sleep. |
| `llm` | DeepSeek chat completion with `systemPrompt` / `userPrompt`; falls back to Gemini Flash if DeepSeek fails and `GEMINI_API_KEY` is set. |
| `agent` | ReAct loop: DeepSeek chooses from the configured `tools` for up to `maxIterations` turns until it answers. |
| `embed` | Chunks `content`, embeds it and stores it in pgvector under `namespace`. |
| `retrieve` | Embeds `query` and returns the `topK` most similar chunks from `namespace`. |
| `human_review` | Pauses until a human approves, rejects or edits the output. |

Nodes reference earlier outputs with `{{node_key.field}}` templates, e.g. `{{trigger.email_body}}` or `{{summarise.text}}`. Referencing a whole node (`{{classify}}`) inlines its output as JSON, which is handy for passing structured data into a prompt.

## 🚀 Quick start

**Prerequisites:** Node 20+, Docker (for Postgres + Redis), a DeepSeek API key.

```bash
# 1. Postgres (pgvector image) + Redis
docker compose up -d

# 2. API + worker
cd backend
cp .env.example .env          # add DEEPSEEK_API_KEY (GEMINI_API_KEY optional)
npm install
npm run prisma:migrate
npm run dev                   # API on :4000
npm run worker                # second terminal: runs queued nodes

# 3. UI
cd ../frontend
cp .env.local.example .env.local
npm install
npm run dev                   # http://localhost:3000
```

<details>
<summary><b>📡 API reference</b></summary>

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` | Liveness |
| `GET` | `/api/workflows` | List workflows |
| `POST` | `/api/workflows` | Create from a JSON DAG (validated) |
| `POST` | `/api/workflows/generate` | Copilot: `{ prompt }` → draft graph (not saved) |
| `GET` | `/api/workflows/:id` | Fetch one graph |
| `PUT` | `/api/workflows/:id` | Replace a graph (validated) |
| `POST` | `/api/workflows/:id/trigger` | Start an execution with the body as trigger payload |
| `GET` | `/api/workflows/:id/executions/:executionId` | Execution status + per-node logs |
| `POST` | `/api/executions/:executionId/nodes/:nodeKey/approve` | Resume a paused branch (optionally with an edited payload) |
| `POST` | `/api/executions/:executionId/nodes/:nodeKey/reject` | Stop a paused branch |

</details>

## 🧠 Engineering decisions

<details open>
<summary><b>Why one queue job per node instead of running the whole graph in one process?</b></summary>

Each node gets its own retries, backoff and log row, a slow LLM call never blocks other executions, delays cost nothing while they wait, and a crashed worker loses at most one step. The trade-off is more round trips to Redis and Postgres, which is fine for automation workloads measured in seconds.
</details>

<details>
<summary><b>Why validate the graph structure at save time?</b></summary>

The orchestrator enqueues whatever an edge points to. A cycle would enqueue jobs forever, and an edge to a deleted node would fail halfway through a run. [`lib/graph.ts`](backend/src/lib/graph.ts) runs a three-colour DFS for cycles and checks triggers, keys, edges and condition branches. It is wired into the zod schema, so manual saves, updates and Copilot drafts all go through the same gate.
</details>

<details>
<summary><b>Why can a numeric condition fail instead of returning false?</b></summary>

`gt`/`lt` on a value that isn't a number usually means a typo in a template path. Quietly taking the `false` branch hides that bug; failing the node puts it in the trace where you can see it.
</details>

<details>
<summary><b>Why does Copilot never save directly?</b></summary>

Model output is a draft. It is validated against the same schema as a manual save, then loaded onto the canvas for a human to review. Nothing runs until someone presses <b>Save</b>.
</details>

<details>
<summary><b>Adding a new LLM provider or agent tool</b></summary>

Providers in [`services/`](backend/src/services) return the same `ChatResult` shape, so a new one is a sibling function plus a branch in `callWithFallback`. Tools implement `ToolImpl` in [`nodes/tools.ts`](backend/src/nodes/tools.ts) and become available to every agent node (or a subset via its `tools` config).
</details>

## ✅ Tests

```bash
cd backend
npm test           # vitest: graph validation, conditions, templates, timeouts, schema
npm run typecheck
```

GitHub Actions runs the backend typecheck and tests and builds the frontend on every push and pull request.

## 📁 Project structure

```
backend/
  prisma/schema.prisma      Workflow, nodes, edges, executions, logs, vector chunks
  src/
    routes/                 REST API + zod schema (with DAG validation)
    execution/orchestrator  start, step, branch, pause/resume, completion
    queue/                  BullMQ queue + worker
    nodes/                  executors for the 9 node types, agent tool registry
    services/               DeepSeek, Gemini, embeddings, Copilot
    lib/                    templates, conditions, graph checks, vector store, timeouts
frontend/
  src/components/           React Flow canvas, custom nodes, Copilot + trace panels
docker-compose.yml          Postgres (pgvector) + Redis
```

## 🗺️ Roadmap

- [ ] Webhook and cron triggers (the manual trigger endpoint is the stand-in today)
- [ ] Parallel fan-in ("wait for all") join node
- [ ] Per-workflow secrets vault for action-node credentials
- [ ] Server-sent events for the trace panel instead of polling

---

<div align="center">

Built by **[Ratneshwar Pandey](https://github.com/RatneshwarPandey12220865)** · [Portfolio](https://ratneshwarpandey12220865.github.io/) · [LinkedIn](https://www.linkedin.com/in/ratneshwar-pandey-a91bb5244)

</div>
