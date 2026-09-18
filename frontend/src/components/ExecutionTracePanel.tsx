"use client";

import { useEffect, useState } from "react";
import type { Execution } from "@/lib/types";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:4000";

const STATUS_COLOR: Record<string, string> = {
  pending: "text-neutral-400",
  running: "text-sky-400",
  awaiting_approval: "text-rose-400",
  succeeded: "text-emerald-400",
  failed: "text-red-500",
  retrying: "text-amber-400",
  rejected: "text-neutral-500 line-through",
};

// Polls a single execution's node logs -- status, latency, token usage per
// node -- and surfaces Approve/Reject controls for any node paused on
// human_review. This is the "tracing view" from the Phase 4 roadmap item.
export default function ExecutionTracePanel({
  workflowId,
  executionId,
  onClose,
}: {
  workflowId: string;
  executionId: string;
  onClose: () => void;
}) {
  const [execution, setExecution] = useState<Execution | null>(null);

  useEffect(() => {
    let cancelled = false;

    const poll = async () => {
      const res = await fetch(`${API_BASE}/api/workflows/${workflowId}/executions/${executionId}`);
      if (!res.ok || cancelled) return;
      const data = (await res.json()) as Execution;
      if (!cancelled) setExecution(data);
    };

    poll();
    const interval = setInterval(poll, 2000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [workflowId, executionId]);

  const decide = async (nodeKey: string, decision: "approve" | "reject") => {
    await fetch(`${API_BASE}/api/executions/${executionId}/nodes/${nodeKey}/${decision}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
  };

  return (
    <div className="absolute right-0 top-0 h-full w-96 overflow-y-auto border-l border-neutral-800 bg-neutral-900/95 p-4 text-sm">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">Execution trace</h2>
        <button onClick={onClose} className="text-neutral-400 hover:text-white">
          ✕
        </button>
      </div>

      {!execution ? (
        <p className="text-neutral-500">Loading...</p>
      ) : (
        <>
          <p className="mb-3 text-xs text-neutral-400">
            status: <span className={STATUS_COLOR[execution.status]}>{execution.status}</span>
          </p>
          <div className="flex flex-col gap-2">
            {execution.logs.map((log) => (
              <div key={log.id} className="rounded border border-neutral-800 p-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs">{log.nodeKey}</span>
                  <span className={`text-xs ${STATUS_COLOR[log.status]}`}>{log.status}</span>
                </div>
                <div className="mt-1 flex gap-3 text-[11px] text-neutral-500">
                  {log.latencyMs != null && <span>{log.latencyMs}ms</span>}
                  {log.provider && <span>{log.provider}</span>}
                  {log.tokensPrompt != null && (
                    <span>
                      {log.tokensPrompt}+{log.tokensCompletion} tok
                    </span>
                  )}
                </div>
                {log.error && <p className="mt-1 text-[11px] text-red-400">{log.error}</p>}
                {log.output != null && (
                  <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-words text-[11px] text-neutral-400">
                    {JSON.stringify(log.output, null, 2)}
                  </pre>
                )}
                {log.status === "awaiting_approval" && (
                  <div className="mt-2 flex gap-2">
                    <button
                      onClick={() => decide(log.nodeKey, "approve")}
                      className="rounded bg-emerald-600 px-2 py-1 text-[11px] hover:bg-emerald-500"
                    >
                      Approve
                    </button>
                    <button
                      onClick={() => decide(log.nodeKey, "reject")}
                      className="rounded bg-red-600 px-2 py-1 text-[11px] hover:bg-red-500"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
