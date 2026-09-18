import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { prisma } from "../db/client";
import { startExecution } from "../execution/orchestrator";
import { generateWorkflowFromPrompt } from "../services/copilot";
import { workflowSchema, type WorkflowPayload } from "./schema";

export const workflowsRouter = Router();

// Prisma can't infer a plain `Record<string, unknown>` as JSON input, so
// node configs (whose shape varies per node type) need an explicit cast.
function toNodeCreateInput(nodes: WorkflowPayload["nodes"]) {
  return nodes.map((n) => ({ ...n, config: n.config as Prisma.InputJsonValue }));
}

// List workflows
workflowsRouter.get("/", async (_req, res) => {
  const workflows = await prisma.workflow.findMany({ orderBy: { updatedAt: "desc" } });
  res.json(workflows);
});

// Create a workflow from the frontend's exported DAG JSON
workflowsRouter.post("/", async (req, res) => {
  const parsed = workflowSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const { name, nodes, edges } = parsed.data;

  const workflow = await prisma.workflow.create({
    data: {
      name,
      nodes: { create: toNodeCreateInput(nodes) },
      edges: { create: edges },
    },
    include: { nodes: true, edges: true },
  });

  res.status(201).json(workflow);
});

// Copilot: turn a natural-language description into a JSON DAG via
// DeepSeek function calling, validated against the same workflow schema
// used by manual save. Does not persist anything -- the frontend loads the
// returned graph onto the canvas and the user still hits "Save".
workflowsRouter.post("/generate", async (req, res) => {
  const { prompt } = req.body as { prompt?: string };
  if (!prompt) return res.status(400).json({ error: "prompt is required" });

  try {
    const draft = await generateWorkflowFromPrompt(prompt);
    const parsed = workflowSchema.safeParse(draft);
    if (!parsed.success) {
      return res.status(422).json({ error: "model produced an invalid graph", details: parsed.error.flatten() });
    }
    res.json(parsed.data);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Fetch a single workflow's graph
workflowsRouter.get("/:id", async (req, res) => {
  const workflow = await prisma.workflow.findUnique({
    where: { id: req.params.id },
    include: { nodes: true, edges: true },
  });
  if (!workflow) return res.status(404).json({ error: "not found" });
  res.json(workflow);
});

// Replace a workflow's graph (used when the canvas is saved again)
workflowsRouter.put("/:id", async (req, res) => {
  const parsed = workflowSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const { name, nodes, edges } = parsed.data;
  const { id } = req.params;

  const workflow = await prisma.$transaction(async (tx) => {
    await tx.workflowNode.deleteMany({ where: { workflowId: id } });
    await tx.workflowEdge.deleteMany({ where: { workflowId: id } });
    return tx.workflow.update({
      where: { id },
      data: {
        name,
        nodes: { create: toNodeCreateInput(nodes) },
        edges: { create: edges },
      },
      include: { nodes: true, edges: true },
    });
  });

  res.json(workflow);
});

// Manually fire a workflow (stand-in for webhook/cron triggers)
workflowsRouter.post("/:id/trigger", async (req, res) => {
  try {
    const execution = await startExecution(req.params.id, req.body ?? {});
    res.status(202).json(execution);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Execution status + per-node logs, for the tracing view
workflowsRouter.get("/:id/executions/:executionId", async (req, res) => {
  const execution = await prisma.execution.findUnique({
    where: { id: req.params.executionId },
    include: { logs: true },
  });
  if (!execution || execution.workflowId !== req.params.id) {
    return res.status(404).json({ error: "not found" });
  }
  res.json(execution);
});
