import { describe, expect, it } from "vitest";
import type { ExecutionContext } from "../nodes/types";
import { resolveDeep, resolveTemplate } from "./template";

const ctx: ExecutionContext = {
  executionId: "exec_1",
  workflowId: "wf_1",
  trigger: { email_body: "Where is my order?", customer: { tier: "gold" } },
  nodes: {
    classify: { output: { label: "shipping", score: 0.92 } },
    tags: { output: ["late", "vip"] },
  },
};

describe("resolveTemplate", () => {
  it("reads trigger fields and nested paths", () => {
    expect(resolveTemplate("Q: {{trigger.email_body}} ({{ trigger.customer.tier }})", ctx)).toBe(
      "Q: Where is my order? (gold)"
    );
  });

  it("reads upstream node outputs", () => {
    expect(resolveTemplate("{{classify.label}}@{{classify.score}}", ctx)).toBe("shipping@0.92");
  });

  it("inlines objects and arrays as JSON instead of [object Object]", () => {
    expect(resolveTemplate("ctx={{classify}}", ctx)).toBe('ctx={"label":"shipping","score":0.92}');
    expect(resolveTemplate("{{tags}}", ctx)).toBe('["late","vip"]');
  });

  it("renders missing references as empty strings", () => {
    expect(resolveTemplate("[{{nope.field}}][{{trigger.missing}}]", ctx)).toBe("[][]");
  });
});

describe("resolveDeep", () => {
  it("resolves strings inside nested config objects and arrays", () => {
    const config = { url: "https://api.example.com/{{classify.label}}", body: { tags: ["{{tags}}"], n: 3 } };
    expect(resolveDeep(config, ctx)).toEqual({
      url: "https://api.example.com/shipping",
      body: { tags: ['["late","vip"]'], n: 3 },
    });
  });
});
