import type { ExecutionContext } from "../nodes/types";

// Resolves "{{node_1.user_email}}" style references against prior node outputs,
// and "{{trigger.foo}}" against the trigger payload.
export function resolveTemplate(input: string, ctx: ExecutionContext): string {
  return input.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_match, path: string) => {
    const [root, ...rest] = path.split(".");
    const base = root === "trigger" ? ctx.trigger : ctx.nodes[root]?.output;
    const value = rest.reduce<unknown>((acc, key) => {
      if (acc && typeof acc === "object") return (acc as Record<string, unknown>)[key];
      return undefined;
    }, base);
    return value === undefined || value === null ? "" : String(value);
  });
}

export function resolveDeep(value: unknown, ctx: ExecutionContext): unknown {
  if (typeof value === "string") return resolveTemplate(value, ctx);
  if (Array.isArray(value)) return value.map((v) => resolveDeep(v, ctx));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, resolveDeep(v, ctx)])
    );
  }
  return value;
}
