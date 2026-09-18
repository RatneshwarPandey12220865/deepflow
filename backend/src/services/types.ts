// Shared shape every chat-completion provider (DeepSeek, Gemini fallback, ...)
// normalizes its response into, so the llm/agent executors don't care which
// provider actually served the call.

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>; // JSON schema
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  toolCallId?: string; // set on role: "tool" messages
  toolCalls?: ToolCall[]; // set on role: "assistant" messages that call tools
}

export interface ChatOptions {
  messages: ChatMessage[];
  model?: string;
  temperature?: number;
  tools?: ToolDefinition[];
}

export interface ChatResult {
  provider: string;
  model: string;
  text: string;
  toolCalls: ToolCall[];
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
}
