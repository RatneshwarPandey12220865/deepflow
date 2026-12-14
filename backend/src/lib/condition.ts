export type ConditionOperator = "eq" | "neq" | "contains" | "gt" | "lt" | "gte" | "lte" | "exists";

export const CONDITION_OPERATORS: readonly ConditionOperator[] = [
  "eq",
  "neq",
  "contains",
  "gt",
  "lt",
  "gte",
  "lte",
  "exists",
];

// Compares two already-resolved template strings. Numeric operators refuse to
// compare non-numbers instead of silently returning false, so a typo in a
// template path shows up as a failed node rather than a wrong branch.
export function evaluateCondition(left: string, operator: string, right: string): boolean {
  switch (operator) {
    case "eq":
      return left === right;
    case "neq":
      return left !== right;
    case "contains":
      return left.includes(right);
    case "exists":
      return left.trim() !== "";
    case "gt":
    case "lt":
    case "gte":
    case "lte": {
      const a = toNumber(left, "left");
      const b = toNumber(right, "right");
      if (operator === "gt") return a > b;
      if (operator === "lt") return a < b;
      if (operator === "gte") return a >= b;
      return a <= b;
    }
    default:
      throw new Error(`unknown operator ${operator}`);
  }
}

function toNumber(value: string, side: string): number {
  const n = Number(value);
  if (value.trim() === "" || Number.isNaN(n)) {
    throw new Error(`condition ${side} side "${value}" is not a number`);
  }
  return n;
}
