import { Router } from "express";
import { resumeAfterReview } from "../execution/orchestrator";

export const executionsRouter = Router();

// Resumes a paused human_review node. `decision` is "approve" or "reject";
// an approval may include an edited `payload` that overrides the node's output
// (e.g. a human-corrected version of a low-confidence AI draft) before
// downstream nodes see it.
executionsRouter.post("/:executionId/nodes/:nodeKey/:decision", async (req, res) => {
  const { executionId, nodeKey, decision } = req.params;

  if (decision !== "approve" && decision !== "reject") {
    return res.status(400).json({ error: "decision must be 'approve' or 'reject'" });
  }

  try {
    await resumeAfterReview(executionId, nodeKey, decision, req.body?.payload);
    res.status(202).json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});
