import { describe, expect, it } from "vitest";
import { findCycle, validateGraph } from "./graph";

const n = (nodeKey: string, type = "action") => ({ nodeKey, type });
const e = (sourceNodeKey: string, targetNodeKey: string, branch?: "true" | "false") => ({
  sourceNodeKey,
  targetNodeKey,
  branch,
});

describe("validateGraph", () => {
  it("accepts a linear trigger -> llm -> action pipeline", () => {
    const nodes = [n("trigger", "trigger"), n("summarise", "llm"), n("notify")];
    expect(validateGraph(nodes, [e("trigger", "summarise"), e("summarise", "notify")])).toEqual([]);
  });

  it("accepts a condition with both branches labelled", () => {
    const nodes = [n("trigger", "trigger"), n("check", "condition"), n("yes"), n("no")];
    const edges = [e("trigger", "check"), e("check", "yes", "true"), e("check", "no", "false")];
    expect(validateGraph(nodes, edges)).toEqual([]);
  });

  it("requires exactly one trigger", () => {
    expect(validateGraph([n("a")], [])).toContain("a workflow needs exactly one trigger node (found 0)");
    expect(validateGraph([n("t1", "trigger"), n("t2", "trigger")], [])).toContain(
      "a workflow needs exactly one trigger node (found 2)"
    );
  });

  it("rejects duplicate node keys", () => {
    expect(validateGraph([n("t", "trigger"), n("x"), n("x")], [])).toContain('duplicate nodeKey "x"');
  });

  it("rejects edges that point at missing nodes", () => {
    const issues = validateGraph([n("t", "trigger")], [e("t", "ghost")]);
    expect(issues).toContain('edge target "ghost" is not a node');
  });

  it("rejects self-loops and edges into the trigger", () => {
    const issues = validateGraph([n("t", "trigger"), n("a")], [e("t", "a"), e("a", "a"), e("a", "t")]);
    expect(issues).toContain('node "a" has an edge to itself');
    expect(issues).toContain('trigger "t" cannot have incoming edges');
  });

  it("requires a branch on edges leaving a condition", () => {
    const issues = validateGraph([n("t", "trigger"), n("c", "condition"), n("a")], [e("t", "c"), e("c", "a")]);
    expect(issues).toContain('edge from condition "c" must set branch to "true" or "false"');
  });

  it("reports a cycle with its path", () => {
    const nodes = [n("t", "trigger"), n("a"), n("b"), n("c")];
    const issues = validateGraph(nodes, [e("t", "a"), e("a", "b"), e("b", "c"), e("c", "a")]);
    expect(issues).toContain("graph has a cycle: a -> b -> c -> a");
  });
});

describe("findCycle", () => {
  it("returns null for a diamond-shaped DAG", () => {
    const nodes = [n("t"), n("a"), n("b"), n("join")];
    expect(findCycle(nodes, [e("t", "a"), e("t", "b"), e("a", "join"), e("b", "join")])).toBeNull();
  });
});
