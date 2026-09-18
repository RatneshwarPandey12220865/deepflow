import type { Prisma } from "@prisma/client";
import { prisma } from "../db/client";
import { nodeExecutors } from "../nodes/executors";
import type { ExecutionContext, GraphEdge, GraphNode } from "../nodes/types";
import { workflowQueue } from "../queue/queue";

export interface RunNodeJobData {
  executionId: string;
  workflowId: string;
  nodeKey: string;
}

async function loadGraph(workflowId: string) {
  const [nodes, edges] = await Promise.all([
    prisma.workflowNode.findMany({ where: { workflowId } }),
    prisma.workflowEdge.findMany({ where: { workflowId } }),
  ]);

  const graphNodes: GraphNode[] = nodes.map((n) => ({
    nodeKey: n.nodeKey,
    type: n.type as GraphNode["type"],
    label: n.label,
    config: n.config as Record<string, unknown>,
  }));

  const graphEdges: GraphEdge[] = edges.map((e) => ({
    sourceNodeKey: e.sourceNodeKey,
    targetNodeKey: e.targetNodeKey,
    branch: (e.branch as GraphEdge["branch"]) ?? null,
  }));

  return { graphNodes, graphEdges };
}

async function loadContext(executionId: string): Promise<ExecutionContext> {
  const execution = await prisma.execution.findUniqueOrThrow({ where: { id: executionId } });
  const logs = await prisma.nodeExecutionLog.findMany({
    where: { executionId, status: "succeeded" },
  });

  const nodes: ExecutionContext["nodes"] = {};
  for (const log of logs) nodes[log.nodeKey] = { output: log.output };

  return {
    executionId,
    workflowId: execution.workflowId,
    trigger: (execution.context as { trigger?: unknown }).trigger ?? {},
    nodes,
  };
}

// Starts an execution: creates the Execution record and enqueues the trigger node(s).
export async function startExecution(workflowId: string, triggerPayload: unknown) {
  const { graphNodes } = await loadGraph(workflowId);
  const triggerNodes = graphNodes.filter((n) => n.type === "trigger");

  if (triggerNodes.length === 0) {
    throw new Error(`workflow ${workflowId} has no trigger node`);
  }

  const execution = await prisma.execution.create({
    data: {
      workflowId,
      status: "running",
      context: { trigger: triggerPayload } as Prisma.InputJsonValue,
    },
  });

  for (const node of triggerNodes) {
    await enqueueNode(execution.id, workflowId, node.nodeKey);
  }

  return execution;
}

async function enqueueNode(executionId: string, workflowId: string, nodeKey: string, delayMs = 0) {
  await prisma.nodeExecutionLog.create({
    data: { executionId, nodeKey, status: "pending" },
  });

  await workflowQueue.add(
    "run-node",
    { executionId, workflowId, nodeKey } satisfies RunNodeJobData,
    { delay: delayMs, attempts: 3, backoff: { type: "exponential", delay: 2000 } }
  );
}

// Runs a single node: executes its logic, records the result, and enqueues
// whichever downstream nodes its outgoing edges point to (honoring
// condition branches). This is what the BullMQ worker calls per job.
export async function runNodeStep(job: RunNodeJobData) {
  const { executionId, workflowId, nodeKey } = job;
  const { graphNodes, graphEdges } = await loadGraph(workflowId);

  const node = graphNodes.find((n) => n.nodeKey === nodeKey);
  if (!node) throw new Error(`node ${nodeKey} not found in workflow ${workflowId}`);

  const executor = nodeExecutors[node.type];
  if (!executor) throw new Error(`no executor registered for node type ${node.type}`);

  const ctx = await loadContext(executionId);
  const startedAt = new Date();

  await prisma.nodeExecutionLog.updateMany({
    where: { executionId, nodeKey },
    data: { status: "running", startedAt, input: ctx.trigger as object },
  });

  try {
    if (node.type === "delay") {
      const ms = Number(node.config.durationMs ?? 0);
      await advanceViaDelay(node, executionId, workflowId, graphEdges, ms);
      return;
    }

    const result = await executor.execute(node, ctx);
    const latencyMs = Date.now() - startedAt.getTime();

    if (result.awaitingApproval) {
      await prisma.nodeExecutionLog.updateMany({
        where: { executionId, nodeKey },
        data: { status: "awaiting_approval", output: result.output as object, endedAt: new Date(), latencyMs },
      });
      await prisma.execution.update({ where: { id: executionId }, data: { status: "awaiting_approval" } });
      return;
    }

    await prisma.nodeExecutionLog.updateMany({
      where: { executionId, nodeKey },
      data: {
        status: "succeeded",
        output: result.output as object,
        endedAt: new Date(),
        latencyMs,
        provider: result.trace?.provider,
        tokensPrompt: result.trace?.tokensPrompt,
        tokensCompletion: result.trace?.tokensCompletion,
      },
    });

    await advanceFrom(node, executionId, workflowId, graphEdges, result.branch);
  } catch (err) {
    await prisma.nodeExecutionLog.updateMany({
      where: { executionId, nodeKey },
      data: {
        status: "failed",
        error: err instanceof Error ? err.message : String(err),
        endedAt: new Date(),
      },
    });
    await prisma.execution.update({ where: { id: executionId }, data: { status: "failed" } });
    throw err; // let BullMQ's retry/backoff (and eventual dead-letter) handle it
  }
}

async function advanceFrom(
  node: GraphNode,
  executionId: string,
  workflowId: string,
  graphEdges: GraphEdge[],
  branch: "true" | "false" | undefined
) {
  const nextEdges = graphEdges.filter((e) => {
    if (e.sourceNodeKey !== node.nodeKey) return false;
    if (node.type !== "condition") return true;
    return e.branch === branch;
  });

  if (nextEdges.length === 0) {
    await maybeCompleteExecution(executionId, workflowId);
    return;
  }

  for (const edge of nextEdges) {
    await enqueueNode(executionId, workflowId, edge.targetNodeKey);
  }
}

// Called by POST /api/executions/:id/nodes/:nodeKey/approve|reject once a
// human_review node's decision comes in. Approving continues the graph from
// that node's outgoing edges; rejecting stops that branch without failing
// the whole execution.
export async function resumeAfterReview(
  executionId: string,
  nodeKey: string,
  decision: "approve" | "reject",
  editedPayload?: unknown
) {
  const log = await prisma.nodeExecutionLog.findFirst({ where: { executionId, nodeKey } });
  if (!log || log.status !== "awaiting_approval") {
    throw new Error(`node ${nodeKey} on execution ${executionId} is not awaiting approval`);
  }

  const execution = await prisma.execution.findUniqueOrThrow({ where: { id: executionId } });
  const { graphNodes, graphEdges } = await loadGraph(execution.workflowId);
  const node = graphNodes.find((n) => n.nodeKey === nodeKey);
  if (!node) throw new Error(`node ${nodeKey} not found in workflow ${execution.workflowId}`);

  if (decision === "reject") {
    await prisma.nodeExecutionLog.update({
      where: { id: log.id },
      data: { status: "rejected" },
    });
    await maybeCompleteExecution(executionId, execution.workflowId);
    return;
  }

  await prisma.nodeExecutionLog.update({
    where: { id: log.id },
    data: {
      status: "succeeded",
      output: editedPayload !== undefined ? (editedPayload as object) : (log.output as object),
    },
  });
  await prisma.execution.update({ where: { id: executionId }, data: { status: "running" } });

  await advanceFrom(node, executionId, execution.workflowId, graphEdges, undefined);
}

async function advanceViaDelay(
  node: GraphNode,
  executionId: string,
  workflowId: string,
  graphEdges: GraphEdge[],
  ms: number
) {
  await prisma.nodeExecutionLog.updateMany({
    where: { executionId, nodeKey: node.nodeKey },
    data: { status: "succeeded", output: { delayedMs: ms }, endedAt: new Date() },
  });

  const nextEdges = graphEdges.filter((e) => e.sourceNodeKey === node.nodeKey);
  if (nextEdges.length === 0) {
    await maybeCompleteExecution(executionId, workflowId);
    return;
  }
  for (const edge of nextEdges) {
    await enqueueNode(executionId, workflowId, edge.targetNodeKey, ms);
  }
}

async function maybeCompleteExecution(executionId: string, _workflowId: string) {
  // Only nodes actually reached (skipped condition branches never get a log)
  // get a row here, so completion just means none of those are still in flight.
  const logs = await prisma.nodeExecutionLog.findMany({ where: { executionId } });
  const stillInFlight = logs.some(
    (l) => l.status === "pending" || l.status === "running" || l.status === "awaiting_approval"
  );

  if (!stillInFlight) {
    const execution = await prisma.execution.findUnique({ where: { id: executionId } });
    if (execution && execution.status !== "failed") {
      await prisma.execution.update({ where: { id: executionId }, data: { status: "succeeded" } });
    }
  }
}
