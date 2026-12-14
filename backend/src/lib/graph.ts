// Structural checks for a workflow graph, run before anything is saved or
// executed. The orchestrator walks edges by enqueueing one job per node, so a
// cycle would enqueue jobs forever and a dangling edge would fail mid-run.
// Catching both at save time turns a runtime incident into a 400.

export interface GraphNodeLike {
  nodeKey: string;
  type: string;
}

export interface GraphEdgeLike {
  sourceNodeKey: string;
  targetNodeKey: string;
  branch?: "true" | "false" | null;
}

export function validateGraph(nodes: GraphNodeLike[], edges: GraphEdgeLike[]): string[] {
  const issues: string[] = [];
  const byKey = new Map<string, GraphNodeLike>();

  for (const node of nodes) {
    if (byKey.has(node.nodeKey)) issues.push(`duplicate nodeKey "${node.nodeKey}"`);
    byKey.set(node.nodeKey, node);
  }

  const triggers = nodes.filter((n) => n.type === "trigger");
  if (triggers.length !== 1) {
    issues.push(`a workflow needs exactly one trigger node (found ${triggers.length})`);
  }

  for (const edge of edges) {
    const source = byKey.get(edge.sourceNodeKey);
    const target = byKey.get(edge.targetNodeKey);
    if (!source) issues.push(`edge source "${edge.sourceNodeKey}" is not a node`);
    if (!target) issues.push(`edge target "${edge.targetNodeKey}" is not a node`);
    if (edge.sourceNodeKey === edge.targetNodeKey) {
      issues.push(`node "${edge.sourceNodeKey}" has an edge to itself`);
    }
    if (target?.type === "trigger") {
      issues.push(`trigger "${target.nodeKey}" cannot have incoming edges`);
    }
    if (source?.type === "condition" && edge.branch !== "true" && edge.branch !== "false") {
      issues.push(`edge from condition "${source.nodeKey}" must set branch to "true" or "false"`);
    }
  }

  const cycle = findCycle(nodes, edges);
  if (cycle) issues.push(`graph has a cycle: ${cycle.join(" -> ")}`);

  return issues;
}

// Depth-first search with three colours; returns the first cycle found as a
// list of node keys (first key repeated at the end), or null for a DAG.
export function findCycle(nodes: GraphNodeLike[], edges: GraphEdgeLike[]): string[] | null {
  const adjacency = new Map<string, string[]>();
  for (const n of nodes) adjacency.set(n.nodeKey, []);
  for (const e of edges) {
    if (adjacency.has(e.sourceNodeKey) && adjacency.has(e.targetNodeKey)) {
      adjacency.get(e.sourceNodeKey)!.push(e.targetNodeKey);
    }
  }

  const WHITE = 0;
  const GREY = 1;
  const BLACK = 2;
  const colour = new Map<string, number>();
  const stack: string[] = [];

  const visit = (key: string): string[] | null => {
    colour.set(key, GREY);
    stack.push(key);
    for (const next of adjacency.get(key) ?? []) {
      const c = colour.get(next) ?? WHITE;
      if (c === GREY) return [...stack.slice(stack.indexOf(next)), next];
      if (c === WHITE) {
        const found = visit(next);
        if (found) return found;
      }
    }
    stack.pop();
    colour.set(key, BLACK);
    return null;
  };

  for (const key of adjacency.keys()) {
    if ((colour.get(key) ?? WHITE) === WHITE) {
      const found = visit(key);
      if (found) return found;
    }
  }
  return null;
}
