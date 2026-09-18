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

export interface ExecutionContext {
  executionId: string;
  workflowId: string;
  // outputs keyed by nodeKey, e.g. context.nodes["node_1"].output
  nodes: Record<string, { output: unknown }>;
  trigger: unknown;
}

export interface GraphNode {
  nodeKey: string;
  type: NodeType;
  label: string;
  config: Record<string, unknown>;
}

export interface GraphEdge {
  sourceNodeKey: string;
  targetNodeKey: string;
  branch?: "true" | "false" | null;
}

export interface NodeResult {
  output: unknown;
  // for condition nodes, which branch to follow next
  branch?: "true" | "false";
  // set by the human_review executor to pause the execution instead of
  // enqueuing downstream nodes; resumed via the /approve or /reject route
  awaitingApproval?: boolean;
  // provider + token usage, when this node called an LLM (surfaced in the
  // tracing view via NodeExecutionLog.provider/tokensPrompt/tokensCompletion)
  trace?: { provider: string; tokensPrompt: number; tokensCompletion: number };
}

export interface NodeExecutor {
  execute(node: GraphNode, ctx: ExecutionContext): Promise<NodeResult>;
}
