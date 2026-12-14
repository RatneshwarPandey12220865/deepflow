import { describe, expect, it } from "vitest";
import { evaluateCondition } from "./condition";

describe("evaluateCondition", () => {
  it.each([
    ["urgent", "eq", "urgent", true],
    ["urgent", "neq", "urgent", false],
    ["refund please", "contains", "refund", true],
    ["10", "gt", "9", true],
    ["10", "lt", "9", false],
    ["5", "gte", "5", true],
    ["5", "lte", "4", false],
    ["anything", "exists", "", true],
    ["   ", "exists", "", false],
  ])("%s %s %s -> %s", (left, op, right, expected) => {
    expect(evaluateCondition(left, op, right)).toBe(expected);
  });

  it("compares numbers numerically, not as strings", () => {
    expect(evaluateCondition("10", "gt", "9")).toBe(true);
    expect("10" > "9").toBe(false);
  });

  it("fails loudly when a numeric operator gets a non-number", () => {
    expect(() => evaluateCondition("", "gt", "3")).toThrow('condition left side "" is not a number');
    expect(() => evaluateCondition("4", "lt", "abc")).toThrow('condition right side "abc" is not a number');
  });

  it("rejects unknown operators", () => {
    expect(() => evaluateCondition("a", "approx", "b")).toThrow("unknown operator approx");
  });
});
