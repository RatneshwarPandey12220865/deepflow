import { z } from "zod";

export const nodeSchema = z.object({
  nodeKey: z.string(),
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

export const workflowSchema = z.object({
  name: z.string(),
  nodes: z.array(nodeSchema),
  edges: z.array(edgeSchema),
});

export type WorkflowPayload = z.infer<typeof workflowSchema>;
