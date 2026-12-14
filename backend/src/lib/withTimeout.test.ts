import { describe, expect, it } from "vitest";
import { withTimeout } from "./withTimeout";

describe("withTimeout", () => {
  it("resolves with the promise's value when it settles in time", async () => {
    await expect(withTimeout(Promise.resolve("ok"), 50, "llm")).resolves.toBe("ok");
  });

  it("rejects with a labelled error when the promise is too slow", async () => {
    const slow = new Promise((resolve) => setTimeout(resolve, 200));
    await expect(withTimeout(slow, 10, "deepseek")).rejects.toThrow("deepseek timed out after 10ms");
  });

  it("passes through the original rejection", async () => {
    await expect(withTimeout(Promise.reject(new Error("boom")), 50, "x")).rejects.toThrow("boom");
  });
});
