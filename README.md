# Workflow Builder

A node-based automation system (Zapier/n8n-style) that's gone AI-native: LLM and
autonomous agent nodes (backed by **DeepSeek**, with a Gemini Flash fallback),
RAG (embed/retrieve) nodes, human-in-the-loop approval, and a natural-language
"copilot" that drafts a workflow graph from a plain-English description.

## Structure

- `frontend/` — Next.js + React Flow canvas. Drag/drop nodes, wire them up,
  export the canvas as a JSON DAG, save it, run it, and watch a live
  execution trace with token/latency stats and approve/reject controls.
- `backend/` — Node.js/TypeScript API (Express) + Prisma/Postgres (+pgvector)
  for workflow storage, BullMQ/Redis for async execution, and an orchestrator
  that walks the graph node by node.
- `docker-compose.yml` — Postgres (pgvector image) + Redis for local dev.

## Running locally

1. `docker compose up -d` — starts Postgres (with the pgvector extension image)
   and Redis.
2. Backend:
   ```
   cd backend
   cp .env.example .env   # fill in DEEPSEEK_API_KEY at minimum
   npm install
   npm run prisma:migrate
   npm run dev             # API on :4000
   npm run worker          # in a second terminal — processes queued node executions
   ```
3. Frontend:
   ```
   cd frontend
   cp .env.local.example .env.local
   npm install
   npm run dev              # UI on :3000
   ```

## Node types

| Type | What it does |
| --- | --- |
| `trigger` | Entry point; every workflow needs exactly one. Its output is the payload passed to `POST /:id/trigger`. |
| `condition` | Evaluates `left <op> right` (after template resolution) and branches down the `true`/`false` edge. |
| `action` | Makes an HTTP request. |
| `delay` | Waits `durationMs` before continuing (scheduled as a delayed BullMQ job, not a blocking sleep). |
| `llm` | Calls DeepSeek chat completions with `systemPrompt`/`userPrompt`; falls back to Gemini Flash if DeepSeek errors/times out and `GEMINI_API_KEY` is set. |
| `agent` | ReAct-style tool-calling loop: DeepSeek picks from the configured `tools` (`http_request`, `search_knowledge_base`) across up to `maxIterations` turns until it gives a final answer. |
| `embed` | Chunks `content`, embeds it, and stores it in the `VectorChunk` table under `namespace` (RAG indexing). |
| `retrieve` | Embeds `query` and does a pgvector cosine-similarity search over `namespace`, returning the top `topK` chunks (RAG retrieval). |
| `human_review` | Pauses the execution; resumes only once a human calls the approve/reject API, optionally overriding the node's output. |

Downstream nodes reference upstream outputs with `{{node_key.field}}` template
syntax (e.g. `{{trigger.email_body}}`, `{{node_1.text}}`), resolved in
`backend/src/lib/template.ts`.

## How it fits together

1. The canvas exports nodes/edges as JSON and `POST/PUT /api/workflows`
   persists them (`WorkflowNode`/`WorkflowEdge` tables).
2. `POST /api/workflows/:id/trigger` creates an `Execution` row and enqueues
   the trigger node(s) onto the `workflow-nodes` BullMQ queue.
3. The worker (`backend/src/queue/worker.ts`) picks up one node per job, runs
   it through `backend/src/nodes/executors.ts`, records the result (status,
   output, provider, token counts, latency) in `NodeExecutionLog`, and
   enqueues whatever the graph's edges point to next — following the
   `true`/`false` branch for condition nodes.
4. Hitting a `human_review` node sets the log to `awaiting_approval` and
   stops there. `POST /api/executions/:executionId/nodes/:nodeKey/approve`
   (or `/reject`) resumes or halts that branch.
5. Failed jobs retry with exponential backoff (BullMQ `attempts`/`backoff`);
   jobs that exhaust retries land in BullMQ's failed set, acting as the
   dead-letter queue.
6. The frontend's execution trace panel polls
   `GET /api/workflows/:id/executions/:executionId` every 2s and shows each
   node's status, latency, provider, and token usage, with inline
   approve/reject buttons for anything awaiting review.

## Copilot (text → workflow)

`POST /api/workflows/generate { prompt }` (`backend/src/services/copilot.ts`)
asks DeepSeek to call a single `emit_workflow` tool describing the full graph,
then validates the result against the same zod schema used for manual saves.
The frontend's Copilot panel loads the returned draft onto the canvas —
nothing is persisted until the user reviews it and clicks **Save workflow**.

## RAG (embed/retrieve)

`backend/src/lib/vectorStore.ts` chunks and embeds text via any
OpenAI-compatible `/embeddings` endpoint (configure `EMBEDDING_API_*`; DeepSeek
doesn't currently publish an embeddings API of its own) and stores vectors in
Postgres via `pgvector`. Similarity search uses raw SQL (`embedding <=>
query::vector`) since Prisma Client doesn't model the `vector` column type.

## Agent tools

`backend/src/nodes/tools.ts` is the tool registry an `agent` node can call:
`http_request` and `search_knowledge_base` (queries the vector store) ship
built in. Add a new tool by implementing `ToolImpl` there and it's
automatically available (or restrict a given agent node to a subset via its
`tools: string[]` config).

## Swapping/adding an LLM provider

Every provider wrapper (`backend/src/services/deepseek.ts`,
`backend/src/services/gemini.ts`) normalizes into the same `ChatResult` shape
(`backend/src/services/types.ts`). To add another one, write a sibling
function with that signature and branch on it inside `executors.ts`'s
`callWithFallback`.
