"use client";

import { useCallback, useMemo, useState } from "react";
import ReactFlow, {
  addEdge,
  Background,
  Controls,
  MiniMap,
  type Connection,
  type Edge,
  type Node,
  type NodeTypes,
  useEdgesState,
  useNodesState,
} from "reactflow";
import "reactflow/dist/style.css";

import BasicNode from "./nodes/BasicNode";
import LlmNode from "./nodes/LlmNode";
import CopilotPanel from "./CopilotPanel";
import ExecutionTracePanel from "./ExecutionTracePanel";
import type { NodeType, WorkflowExport, WorkflowNodeData } from "@/lib/types";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:4000";

const NODE_TYPES: NodeTypes = {
  trigger: BasicNode,
  condition: BasicNode,
  action: BasicNode,
  delay: BasicNode,
  llm: LlmNode,
  agent: BasicNode,
  embed: BasicNode,
  retrieve: BasicNode,
  human_review: BasicNode,
};

let idCounter = 0;
function nextId(prefix: string) {
  idCounter += 1;
  return `${prefix}_${idCounter}`;
}

const PALETTE: { type: NodeType; label: string }[] = [
  { type: "trigger", label: "Trigger" },
  { type: "condition", label: "Condition" },
  { type: "action", label: "Action" },
  { type: "delay", label: "Delay" },
  { type: "llm", label: "DeepSeek LLM" },
  { type: "agent", label: "Agent (tool-calling)" },
  { type: "embed", label: "Embed (RAG index)" },
  { type: "retrieve", label: "Retrieve (RAG query)" },
  { type: "human_review", label: "Human review" },
];

export default function WorkflowCanvas() {
  const [nodes, setNodes, onNodesChange] = useNodesState<WorkflowNodeData>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [workflowId, setWorkflowId] = useState<string | null>(null);
  const [workflowName, setWorkflowName] = useState("Untitled workflow");
  const [status, setStatus] = useState<string>("");
  const [activeExecutionId, setActiveExecutionId] = useState<string | null>(null);

  const onConnect = useCallback(
    (connection: Connection) => {
      const branch = connection.sourceHandle === "true" || connection.sourceHandle === "false"
        ? connection.sourceHandle
        : undefined;
      setEdges((eds) => addEdge({ ...connection, data: { branch } }, eds));
    },
    [setEdges]
  );

  const addNode = useCallback(
    (type: NodeType, label: string) => {
      const id = nextId(type);
      const newNode: Node<WorkflowNodeData> = {
        id,
        type,
        position: { x: 100 + nodes.length * 40, y: 100 + nodes.length * 60 },
        data: { label, type, config: defaultConfigFor(type) },
      };
      setNodes((nds) => [...nds, newNode]);
    },
    [nodes.length, setNodes]
  );

  const exportGraph = useCallback((): WorkflowExport => {
    return {
      name: workflowName,
      nodes: nodes.map((n) => ({
        nodeKey: n.id,
        type: n.data.type,
        label: n.data.label,
        config: n.data.config,
        posX: n.position.x,
        posY: n.position.y,
      })),
      edges: edges.map((e) => ({
        sourceNodeKey: e.source,
        targetNodeKey: e.target,
        branch: (e.data as { branch?: "true" | "false" } | undefined)?.branch ?? null,
      })),
    };
  }, [nodes, edges, workflowName]);

  const save = useCallback(async () => {
    setStatus("Saving...");
    const body = exportGraph();
    const url = workflowId ? `${API_BASE}/api/workflows/${workflowId}` : `${API_BASE}/api/workflows`;
    const method = workflowId ? "PUT" : "POST";

    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      setStatus(`Save failed: ${res.status}`);
      return;
    }

    const saved = await res.json();
    setWorkflowId(saved.id);
    setStatus(`Saved (${saved.id})`);
  }, [exportGraph, workflowId]);

  const runNow = useCallback(async () => {
    if (!workflowId) {
      setStatus("Save the workflow before running it.");
      return;
    }
    setStatus("Triggering...");
    const res = await fetch(`${API_BASE}/api/workflows/${workflowId}/trigger`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const data = await res.json();
    setStatus(res.ok ? `Execution started: ${data.id}` : `Trigger failed: ${data.error}`);
    if (res.ok) setActiveExecutionId(data.id);
  }, [workflowId]);

  // Loads a copilot-generated (or otherwise externally produced) graph onto
  // the canvas, replacing whatever's there. The workflow still isn't
  // persisted until "Save workflow" is clicked.
  const loadGraph = useCallback(
    (graph: WorkflowExport) => {
      setWorkflowName(graph.name);
      setWorkflowId(null);

      const importedNodes: Node<WorkflowNodeData>[] = graph.nodes.map((n, i) => ({
        id: n.nodeKey,
        type: n.type,
        position: n.posX || n.posY ? { x: n.posX, y: n.posY } : { x: 120, y: 80 + i * 140 },
        data: { label: n.label, type: n.type, config: n.config },
      }));

      const importedEdges: Edge[] = graph.edges.map((e, i) => ({
        id: `${e.sourceNodeKey}-${e.targetNodeKey}-${i}`,
        source: e.sourceNodeKey,
        target: e.targetNodeKey,
        sourceHandle: e.branch ?? undefined,
        data: { branch: e.branch ?? undefined },
      }));

      setNodes(importedNodes);
      setEdges(importedEdges);
      setStatus("Copilot draft loaded — review and Save when ready.");
    },
    [setNodes, setEdges]
  );

  const nodeTypes = useMemo(() => NODE_TYPES, []);

  return (
    <div className="flex h-screen w-screen bg-neutral-900 text-white">
      <aside className="w-64 shrink-0 border-r border-neutral-800 p-4">
        <input
          className="mb-4 w-full rounded bg-neutral-800 px-2 py-1 text-sm"
          value={workflowName}
          onChange={(e) => setWorkflowName(e.target.value)}
        />
        <h2 className="mb-2 text-xs font-semibold uppercase text-neutral-400">Add node</h2>
        <div className="flex flex-col gap-2">
          {PALETTE.map((item) => (
            <button
              key={item.type}
              onClick={() => addNode(item.type, item.label)}
              className="rounded bg-neutral-800 px-3 py-2 text-left text-sm hover:bg-neutral-700"
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="mt-6 flex flex-col gap-2">
          <button onClick={save} className="rounded bg-blue-600 px-3 py-2 text-sm hover:bg-blue-500">
            Save workflow
          </button>
          <button onClick={runNow} className="rounded bg-emerald-600 px-3 py-2 text-sm hover:bg-emerald-500">
            Run now
          </button>
        </div>

        {status && <p className="mt-4 text-xs text-neutral-400">{status}</p>}

        <CopilotPanel onGenerated={loadGraph} />
      </aside>

      <div className="relative flex-1">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          nodeTypes={nodeTypes}
          fitView
        >
          <Background />
          <Controls />
          <MiniMap />
        </ReactFlow>

        {workflowId && activeExecutionId && (
          <ExecutionTracePanel
            workflowId={workflowId}
            executionId={activeExecutionId}
            onClose={() => setActiveExecutionId(null)}
          />
        )}
      </div>
    </div>
  );
}

function defaultConfigFor(type: NodeType): Record<string, unknown> {
  switch (type) {
    case "llm":
      return { systemPrompt: "", userPrompt: "", model: "deepseek-chat", temperature: 0.7 };
    case "condition":
      return { left: "", operator: "eq", right: "" };
    case "action":
      return { url: "", method: "GET" };
    case "delay":
      return { durationMs: 5000 };
    case "agent":
      return { goal: "", tools: [], maxIterations: 6 };
    case "embed":
      return { namespace: "default", content: "" };
    case "retrieve":
      return { namespace: "default", query: "", topK: 4 };
    case "human_review":
      return { message: "Please review before continuing." };
    default:
      return {};
  }
}
