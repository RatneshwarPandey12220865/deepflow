import fetch from "node-fetch";
import { queryChunks } from "../lib/vectorStore";
import type { ToolDefinition } from "../services/types";

// Built-in tools an "agent" node can call. Each tool's JSON-schema
// `parameters` is what gets sent to the model as its function signature;
// `run` is what actually executes when the model decides to call it.
export interface ToolImpl {
  definition: ToolDefinition;
  run(args: Record<string, unknown>, workflowId: string): Promise<unknown>;
}

const httpRequestTool: ToolImpl = {
  definition: {
    name: "http_request",
    description: "Make an HTTP request and return the response body.",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string" },
        method: { type: "string", enum: ["GET", "POST", "PUT", "DELETE"] },
        body: { type: "object" },
      },
      required: ["url"],
    },
  },
  async run(args) {
    const { url, method = "GET", body } = args as { url: string; method?: string; body?: unknown };
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const contentType = res.headers.get("content-type") ?? "";
    return contentType.includes("application/json") ? res.json() : res.text();
  },
};

const searchKnowledgeBaseTool: ToolImpl = {
  definition: {
    name: "search_knowledge_base",
    description: "Search the workflow's vector store (chunks embedded by an 'embed' node) for relevant context.",
    parameters: {
      type: "object",
      properties: {
        namespace: { type: "string", description: "the collection to search" },
        query: { type: "string" },
      },
      required: ["namespace", "query"],
    },
  },
  async run(args, workflowId) {
    const { namespace, query } = args as { namespace: string; query: string };
    return queryChunks(workflowId, namespace, query);
  },
};

export const toolRegistry: Record<string, ToolImpl> = {
  http_request: httpRequestTool,
  search_knowledge_base: searchKnowledgeBaseTool,
};

export function resolveTools(names: string[] | undefined): ToolImpl[] {
  if (!names?.length) return Object.values(toolRegistry);
  return names.map((n) => toolRegistry[n]).filter((t): t is ToolImpl => Boolean(t));
}
