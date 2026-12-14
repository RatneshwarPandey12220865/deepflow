import { z } from "zod";
import { validateGraph } from "../lib/graph";

export const nodeSchema = z.object({
  nodeKey: z.string().min(1),
  type: z.enum(["trigger", "condition", "action", "delay", "llm", "agent", "embed", "retrieve", "human_review"]),
  label: z.string(),
  config: z.record(z.unknown()),
  posX: z.number().default(0),
  posY: z.number().default(0),
});

export const edgeSchema = z.object({
  sourceNodeKey: z.string(),
  targetNodeKey: z.string(),
  branch: z.enum(["true", "false"]).nullish(),
});

// Shape first, then structure: the same check guards manual saves, updates
// and Copilot drafts, so a cyclic or dangling graph never reaches the queue.
export const workflowSchema = z
  .object({
    name: z.string().min(1),
    nodes: z.array(nodeSchema),
    edges: z.array(edgeSchema),
  })
  .superRefine((wf, ctx) => {
    for (const message of validateGraph(wf.nodes, wf.edges)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    }
  });

export type WorkflowPayload = z.infer<typeof workflowSchema>;
