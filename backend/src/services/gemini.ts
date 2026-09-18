import fetch from "node-fetch";
import { withTimeout } from "../lib/withTimeout";
import type { ChatOptions, ChatResult } from "./types";

// Fallback provider (per the roadmap: "fallback to Gemini Flash if the
// primary model times out"). Gemini's REST API isn't OpenAI-shaped, so this
// wrapper normalizes into the same ChatResult contract as deepseek.ts —
// tool calling isn't implemented here, only plain text completion, since
// the fallback only ever covers the LLM node, not the agent node.
export async function callGemini(opts: ChatOptions): Promise<ChatResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  const apiBase = process.env.GEMINI_API_BASE ?? "https://generativelanguage.googleapis.com/v1beta";
  const model = opts.model ?? process.env.GEMINI_MODEL ?? "gemini-1.5-flash";
  const timeoutMs = Number(process.env.DEEPSEEK_TIMEOUT_MS ?? 20000);

  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not set");
  }

  const systemMessages = opts.messages.filter((m) => m.role === "system").map((m) => m.content);
  const turns = opts.messages
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));

  const request = fetch(`${apiBase}/models/${model}:generateContent?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: turns,
      systemInstruction: systemMessages.length ? { parts: [{ text: systemMessages.join("\n") }] } : undefined,
      generationConfig: { temperature: opts.temperature ?? 0.7 },
    }),
  });

  const res = await withTimeout(request, timeoutMs, "Gemini request");

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Gemini API error ${res.status}: ${body}`);
  }

  const data = (await res.json()) as {
    candidates: { content: { parts: { text: string }[] } }[];
    usageMetadata?: { promptTokenCount: number; candidatesTokenCount: number; totalTokenCount: number };
  };

  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") ?? "";

  return {
    provider: "gemini",
    model,
    text,
    toolCalls: [],
    usage: {
      promptTokens: data.usageMetadata?.promptTokenCount ?? 0,
      completionTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
      totalTokens: data.usageMetadata?.totalTokenCount ?? 0,
    },
  };
}
