"use client";

import { useState } from "react";
import type { WorkflowExport } from "@/lib/types";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:4000";

// Natural-language -> workflow graph. Calls the backend copilot endpoint,
// which uses DeepSeek function calling to emit a node/edge graph, and hands
// the (still unsaved) result back to the canvas to render.
export default function CopilotPanel({ onGenerated }: { onGenerated: (graph: WorkflowExport) => void }) {
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generate = async () => {
    if (!prompt.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/api/workflows/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? `Request failed (${res.status})`);
        return;
      }
      onGenerated(data as WorkflowExport);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="border-t border-neutral-800 p-4">
      <h2 className="mb-2 text-xs font-semibold uppercase text-neutral-400">Copilot</h2>
      <textarea
        className="h-20 w-full resize-none rounded bg-neutral-800 px-2 py-1 text-sm"
        placeholder='e.g. "If an email arrives, summarize it with AI, and if positive, send a Slack message"'
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
      />
      <button
        onClick={generate}
        disabled={busy}
        className="mt-2 w-full rounded bg-fuchsia-600 px-3 py-2 text-sm hover:bg-fuchsia-500 disabled:opacity-50"
      >
        {busy ? "Generating..." : "Generate workflow"}
      </button>
      {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
    </div>
  );
}
