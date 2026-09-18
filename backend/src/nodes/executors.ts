import { resolveDeep, resolveTemplate } from "../lib/template";
import { queryChunks, upsertChunks } from "../lib/vectorStore";
import { callDeepseek } from "../services/deepseek";
import { callGemini } from "../services/gemini";
import type { ChatMessage } from "../services/types";
import { resolveTools } from "./tools";
import type { ExecutionContext, GraphNode, NodeExecutor, NodeResult } from "./types";

const triggerExecutor: NodeExecutor = {
  async execute(_node: GraphNode, ctx: ExecutionContext): Promise<NodeResult> {
    return { output: ctx.trigger };
  },
};

const actionExecutor: NodeExecutor = {
  async execute(node: GraphNode, ctx: ExecutionContext): Promise<NodeResult> {
    const config = resolveDeep(node.config, ctx) as {
      url?: string;
      method?: string;
      headers?: Record<string, string>;
      body?: unknown;
    };

    if (!config.url) {
      throw new Error(`action node ${node.nodeKey} is missing a url`);
    }

    const res = await fetch(config.url, {
      method: config.method ?? "GET",
      headers: { "Content-Type": "application/json", ...config.headers },
      body: config.body ? JSON.stringify(config.body) : undefined,
    });

    const contentType = res.headers.get("content-type") ?? "";
    const output = contentType.includes("application/json") ? await res.json() : await res.text();

    if (!res.ok) {
      throw new Error(`action node ${node.nodeKey} failed with status ${res.status}`);
    }

    return { output };
  },
};

const conditionExecutor: NodeExecutor = {
  async execute(node: GraphNode, ctx: ExecutionContext): Promise<NodeResult> {
    const { left, operator, right } = node.config as {
      left: string;
      operator: "eq" | "neq" | "contains" | "gt" | "lt";
      right: string;
    };

    const resolvedLeft = resolveTemplate(left, ctx);
    const resolvedRight = resolveTemplate(right, ctx);

    let passed: boolean;
    switch (operator) {
      case "eq":
        passed = resolvedLeft === resolvedRight;
        break;
      case "neq":
        passed = resolvedLeft !== resolvedRight;
        break;
      case "contains":
        passed = resolvedLeft.includes(resolvedRight);
        break;
      case "gt":
        passed = Number(resolvedLeft) > Number(resolvedRight);
        break;
      case "lt":
        passed = Number(resolvedLeft) < Number(resolvedRight);
        break;
      default:
        throw new Error(`unknown operator ${operator}`);
    }

    return { output: { passed }, branch: passed ? "true" : "false" };
  },
};

const delayExecutor: NodeExecutor = {
  async execute(node: GraphNode): Promise<NodeResult> {
    const ms = Number(node.config.durationMs ?? 0);
    // Real scheduling happens in the queue layer via a delayed job; this
    // executor is only reached once that delay has already elapsed.
    return { output: { delayedMs: ms } };
  },
};

// Calls DeepSeek first; if it errors or times out and GEMINI_API_KEY is
// configured, falls back to Gemini Flash so a single provider outage
// doesn't fail the node outright.
async function callWithFallback(messages: ChatMessage[], model?: string, temperature?: number) {
  try {
    return await callDeepseek({ messages, model, temperature });
  } catch (err) {
    if (!process.env.GEMINI_API_KEY) throw err;
    console.warn("DeepSeek call failed, falling back to Gemini:", (err as Error).message);
    return callGemini({ messages, temperature });
  }
}

const llmExecutor: NodeExecutor = {
  async execute(node: GraphNode, ctx: ExecutionContext): Promise<NodeResult> {
    const config = node.config as {
      systemPrompt?: string;
      userPrompt: string;
      model?: string;
      temperature?: number;
    };

    const messages: ChatMessage[] = [
      ...(config.systemPrompt
        ? [{ role: "system" as const, content: resolveTemplate(config.systemPrompt, ctx) }]
        : []),
      { role: "user", content: resolveTemplate(config.userPrompt, ctx) },
    ];

    const result = await callWithFallback(messages, config.model, config.temperature);

    return {
      output: { text: result.text, model: result.model, provider: result.provider, usage: result.usage },
      trace: {
        provider: result.provider,
        tokensPrompt: result.usage.promptTokens,
        tokensCompletion: result.usage.completionTokens,
      },
    };
  },
};

// A ReAct-style tool-calling agent: loops calling DeepSeek with the
// configured tool set, executing whichever tools the model asks for, and
// feeding results back until it returns a final text answer or the
// iteration cap is hit.
const agentExecutor: NodeExecutor = {
  async execute(node: GraphNode, ctx: ExecutionContext): Promise<NodeResult> {
    const config = node.config as {
      systemPrompt?: string;
      goal: string;
      tools?: string[];
      maxIterations?: number;
      model?: string;
    };

    const tools = resolveTools(config.tools);
    const maxIterations = config.maxIterations ?? 6;

    const messages: ChatMessage[] = [
      {
        role: "system",
        content:
          (config.systemPrompt ? resolveTemplate(config.systemPrompt, ctx) + "\n\n" : "") +
          "You are an autonomous agent. Use the available tools as needed, then give a final answer.",
      },
      { role: "user", content: resolveTemplate(config.goal, ctx) },
    ];

    let lastUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
    let lastProvider = "deepseek";
    const toolLog: { name: string; arguments: unknown; result: unknown }[] = [];

    for (let i = 0; i < maxIterations; i++) {
      const result = await callDeepseek({
        messages,
        model: config.model,
        tools: tools.map((t) => t.definition),
      });

      lastUsage = {
        promptTokens: lastUsage.promptTokens + result.usage.promptTokens,
        completionTokens: lastUsage.completionTokens + result.usage.completionTokens,
        totalTokens: lastUsage.totalTokens + result.usage.totalTokens,
      };
      lastProvider = result.provider;

      if (result.toolCalls.length === 0) {
        return {
          output: { text: result.text, toolCalls: toolLog, usage: lastUsage },
          trace: {
            provider: lastProvider,
            tokensPrompt: lastUsage.promptTokens,
            tokensCompletion: lastUsage.completionTokens,
          },
        };
      }

      messages.push({ role: "assistant", content: result.text, toolCalls: result.toolCalls });

      for (const call of result.toolCalls) {
        const tool = tools.find((t) => t.definition.name === call.name);
        const toolResult = tool
          ? await tool.run(call.arguments, ctx.workflowId)
          : { error: `unknown tool ${call.name}` };

        toolLog.push({ name: call.name, arguments: call.arguments, result: toolResult });
        messages.push({ role: "tool", toolCallId: call.id, content: JSON.stringify(toolResult) });
      }
    }

    return {
      output: { text: "Max iterations reached without a final answer.", toolCalls: toolLog, usage: lastUsage },
      trace: {
        provider: lastProvider,
        tokensPrompt: lastUsage.promptTokens,
        tokensCompletion: lastUsage.completionTokens,
      },
    };
  },
};

const embedExecutor: NodeExecutor = {
  async execute(node: GraphNode, ctx: ExecutionContext): Promise<NodeResult> {
    const config = node.config as { namespace: string; content: string };
    const content = resolveTemplate(config.content, ctx);
    const chunkCount = await upsertChunks(ctx.workflowId, config.namespace, content);
    return { output: { namespace: config.namespace, chunksIndexed: chunkCount } };
  },
};

const retrieveExecutor: NodeExecutor = {
  async execute(node: GraphNode, ctx: ExecutionContext): Promise<NodeResult> {
    const config = node.config as { namespace: string; query: string; topK?: number };
    const query = resolveTemplate(config.query, ctx);
    const matches = await queryChunks(ctx.workflowId, config.namespace, query, config.topK ?? 4);
    return { output: { matches } };
  },
};

// Pauses the execution for a human decision. The orchestrator special-cases
// `awaitingApproval` to stop enqueuing downstream nodes until
// POST /api/executions/:id/nodes/:nodeKey/approve|reject is called.
const humanReviewExecutor: NodeExecutor = {
  async execute(node: GraphNode, ctx: ExecutionContext): Promise<NodeResult> {
    const config = node.config as { message?: string; payload?: unknown };
    return {
      output: {
        message: config.message ? resolveTemplate(config.message, ctx) : "Awaiting human review",
        payload: resolveDeep(config.payload, ctx),
      },
      awaitingApproval: true,
    };
  },
};

export const nodeExecutors: Record<string, NodeExecutor> = {
  trigger: triggerExecutor,
  action: actionExecutor,
  condition: conditionExecutor,
  delay: delayExecutor,
  llm: llmExecutor,
  agent: agentExecutor,
  embed: embedExecutor,
  retrieve: retrieveExecutor,
  human_review: humanReviewExecutor,
};
