export type NodeType =
  | "trigger"
  | "condition"
  | "action"
  | "delay"
  | "llm"
  | "agent"
  | "embed"
  | "retrieve"
  | "human_review";

export interface WorkflowNodeData {
  label: string;
  type: NodeType;
  config: Record<string, unknown>;
}

// The JSON DAG shape sent to the backend (POST/PUT /api/workflows).
export interface WorkflowExport {
  name: string;
  nodes: {
    nodeKey: string;
    type: NodeType;
    label: string;
    config: Record<string, unknown>;
    posX: number;
    posY: number;
  }[];
  edges: {
    sourceNodeKey: string;
    targetNodeKey: string;
    branch?: "true" | "false" | null;
  }[];
}

export interface NodeExecutionLog {
  id: string;
  nodeKey: string;
  status: "pending" | "running" | "awaiting_approval" | "succeeded" | "failed" | "retrying" | "rejected";
  attempt: number;
  input: unknown;
  output: unknown;
  error: string | null;
  provider: string | null;
  tokensPrompt: number | null;
  tokensCompletion: number | null;
  latencyMs: number | null;
  startedAt: string | null;
  endedAt: string | null;
}

export interface Execution {
  id: string;
  workflowId: string;
  status: "pending" | "running" | "awaiting_approval" | "succeeded" | "failed";
  context: unknown;
  createdAt: string;
  updatedAt: string;
  logs: NodeExecutionLog[];
}
