import { callDeepseek } from "./deepseek";
import type { ChatMessage, ToolDefinition } from "./types";

// The single tool DeepSeek is forced to call: emitting a workflow graph.
// Its JSON-schema `parameters` doubles as the model's contract for what a
// valid node/edge shape looks like, mirroring routes/schema.ts loosely
// enough for the model to follow, then re-validated with zod on return.
const emitWorkflowTool: ToolDefinition = {
  name: "emit_workflow",
  description: "Emit the generated workflow as a node/edge graph.",
  parameters: {
    type: "object",
    properties: {
      name: { type: "string" },
      nodes: {
        type: "array",
        items: {
          type: "object",
          properties: {
            nodeKey: { type: "string", description: "unique id, e.g. node_1" },
            type: {
              type: "string",
              enum: ["trigger", "condition", "action", "delay", "llm", "agent", "embed", "retrieve", "human_review"],
            },
            label: { type: "string" },
            config: { type: "object", description: "node-specific config, e.g. userPrompt for llm nodes" },
            posX: { type: "number" },
            posY: { type: "number" },
          },
          required: ["nodeKey", "type", "label", "config"],
        },
      },
      edges: {
        type: "array",
        items: {
          type: "object",
          properties: {
            sourceNodeKey: { type: "string" },
            targetNodeKey: { type: "string" },
            branch: { type: "string", enum: ["true", "false"] },
          },
          required: ["sourceNodeKey", "targetNodeKey"],
        },
      },
    },
    required: ["name", "nodes", "edges"],
  },
};

const SYSTEM_PROMPT = `You turn a plain-language automation description into a workflow graph.
Node types: trigger (start), condition (branches true/false), action (HTTP call), delay, llm (calls DeepSeek with systemPrompt/userPrompt), agent (tool-calling loop with goal/tools/maxIterations), embed (indexes content into a vector store: namespace/content), retrieve (queries it: namespace/query/topK), human_review (pauses for approval: message/payload).
Every workflow needs exactly one trigger node, and the graph must be acyclic (a DAG). Condition nodes take left/operator/right, where operator is one of eq, neq, contains, gt, lt, gte, lte, exists, and each of their outgoing edges sets branch to "true" or "false". Downstream nodes reference upstream outputs with {{node_key.field}} template syntax, e.g. {{trigger.email_body}} or {{node_1.text}}.
Always respond by calling emit_workflow with the full graph -- never plain text.`;

export async function generateWorkflowFromPrompt(prompt: string) {
  const messages: ChatMessage[] = [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: prompt },
  ];

  const result = await callDeepseek({ messages, tools: [emitWorkflowTool], temperature: 0.2 });

  const call = result.toolCalls.find((c) => c.name === "emit_workflow");
  if (!call) {
    throw new Error("Model did not return a workflow graph. Try rephrasing the request.");
  }

  return call.arguments;
}
