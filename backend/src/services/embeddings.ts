import fetch from "node-fetch";
import { withTimeout } from "../lib/withTimeout";

// Any OpenAI-compatible /embeddings endpoint works here; kept separate from
// deepseek.ts because DeepSeek does not currently publish an embeddings
// endpoint of its own.
export async function embed(texts: string[]): Promise<number[][]> {
  const apiKey = process.env.EMBEDDING_API_KEY;
  const apiBase = process.env.EMBEDDING_API_BASE ?? "https://api.openai.com/v1";
  const model = process.env.EMBEDDING_MODEL ?? "text-embedding-3-small";

  if (!apiKey) {
    throw new Error("EMBEDDING_API_KEY is not set");
  }

  const request = fetch(`${apiBase}/embeddings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model, input: texts }),
  });

  const res = await withTimeout(request, 20000, "Embeddings request");

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Embeddings API error ${res.status}: ${body}`);
  }

  const data = (await res.json()) as { data: { embedding: number[] }[] };
  return data.data.map((d) => d.embedding);
}

export function chunkText(text: string, chunkSize = 800, overlap = 100): string[] {
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    const end = Math.min(start + chunkSize, text.length);
    chunks.push(text.slice(start, end));
    start += chunkSize - overlap;
  }
  return chunks;
}
