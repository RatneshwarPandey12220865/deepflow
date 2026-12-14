import { describe, expect, it } from "vitest";
import { workflowSchema } from "./schema";

const node = (nodeKey: string, type: string) => ({ nodeKey, type, label: nodeKey, config: {} });

describe("workflowSchema", () => {
  it("accepts a valid graph and fills in canvas positions", () => {
    const parsed = workflowSchema.parse({
      name: "Triage inbox",
      nodes: [node("trigger", "trigger"), node("summarise", "llm")],
      edges: [{ sourceNodeKey: "trigger", targetNodeKey: "summarise" }],
    });
    expect(parsed.nodes[0]).toMatchObject({ posX: 0, posY: 0 });
  });

  it("rejects a cyclic graph with a readable message", () => {
    const result = workflowSchema.safeParse({
      name: "Loop",
      nodes: [node("t", "trigger"), node("a", "llm"), node("b", "action")],
      edges: [
        { sourceNodeKey: "t", targetNodeKey: "a" },
        { sourceNodeKey: "a", targetNodeKey: "b" },
        { sourceNodeKey: "b", targetNodeKey: "a" },
      ],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.flatten().formErrors).toContain("graph has a cycle: a -> b -> a");
    }
  });

  it("rejects unknown node types", () => {
    const result = workflowSchema.safeParse({ name: "x", nodes: [node("t", "teleport")], edges: [] });
    expect(result.success).toBe(false);
  });
});
