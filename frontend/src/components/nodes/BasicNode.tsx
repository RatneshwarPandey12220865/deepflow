"use client";

import { Handle, Position, type NodeProps } from "reactflow";
import type { WorkflowNodeData } from "@/lib/types";

const STYLE_BY_TYPE: Record<string, { border: string; bg: string; icon: string }> = {
  trigger: { border: "border-emerald-500", bg: "bg-emerald-950/40", icon: "⚡" },
  condition: { border: "border-amber-500", bg: "bg-amber-950/40", icon: "🔀" },
  action: { border: "border-sky-500", bg: "bg-sky-950/40", icon: "🔧" },
  delay: { border: "border-slate-500", bg: "bg-slate-800/40", icon: "⏱️" },
  agent: { border: "border-fuchsia-500", bg: "bg-fuchsia-950/40", icon: "🤖" },
  embed: { border: "border-teal-500", bg: "bg-teal-950/40", icon: "📚" },
  retrieve: { border: "border-cyan-500", bg: "bg-cyan-950/40", icon: "🔍" },
  human_review: { border: "border-rose-500", bg: "bg-rose-950/40", icon: "🧑‍⚖️" },
};

export default function BasicNode({ data }: NodeProps<WorkflowNodeData>) {
  const style = STYLE_BY_TYPE[data.type] ?? STYLE_BY_TYPE.action;

  return (
    <div
      className={`rounded-lg border-2 ${style.border} ${style.bg} px-4 py-3 text-sm text-white shadow-md min-w-[180px]`}
    >
      <Handle type="target" position={Position.Top} />
      <div className="flex items-center gap-2 font-semibold">
        <span>{style.icon}</span>
        <span>{data.label}</span>
      </div>
      <div className="mt-1 text-xs text-white/60">{data.type}</div>
      {data.type === "condition" ? (
        <>
          <Handle type="source" position={Position.Bottom} id="true" style={{ left: "30%" }} />
          <Handle type="source" position={Position.Bottom} id="false" style={{ left: "70%" }} />
        </>
      ) : (
        <Handle type="source" position={Position.Bottom} />
      )}
    </div>
  );
}
