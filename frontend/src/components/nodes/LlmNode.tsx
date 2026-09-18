"use client";

import { Handle, Position, type NodeProps } from "reactflow";
import type { WorkflowNodeData } from "@/lib/types";

// The AI Prompt node: calls the DeepSeek chat completions API on the
// backend, with a system prompt, user prompt, and template variables like
// {{node_1.output}} resolved against upstream node outputs.
export default function LlmNode({ data }: NodeProps<WorkflowNodeData>) {
  return (
    <div className="rounded-lg border-2 border-violet-500 bg-violet-950/40 px-4 py-3 text-sm text-white shadow-md min-w-[220px]">
      <Handle type="target" position={Position.Top} />
      <div className="flex items-center gap-2 font-semibold text-violet-300">
        <span>🧠</span>
        <span>{data.label || "DeepSeek LLM"}</span>
      </div>
      <div className="mt-1 text-xs text-violet-200/80">
        model: {(data.config.model as string) || "deepseek-chat"}
      </div>
      <div className="mt-1 line-clamp-2 text-xs text-violet-100/70">
        {(data.config.userPrompt as string) || "Set a user prompt..."}
      </div>
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}
