import "dotenv/config";
import { Worker } from "bullmq";
import { connection } from "./queue";
import { runNodeStep, type RunNodeJobData } from "../execution/orchestrator";

// Failed jobs that exhaust attempts stay in BullMQ's "failed" set, which
// doubles as our dead-letter queue -- inspectable via the Bull dashboard or
// `workflowQueue.getFailed()` without crashing the rest of the pipeline.
const worker = new Worker<RunNodeJobData>(
  "workflow-nodes",
  async (job) => {
    await runNodeStep(job.data);
  },
  { connection, concurrency: 10 }
);

worker.on("completed", (job) => {
  console.log(`[worker] node ${job.data.nodeKey} succeeded (execution ${job.data.executionId})`);
});

worker.on("failed", (job, err) => {
  console.error(`[worker] node ${job?.data.nodeKey} failed:`, err.message);
});

console.log("Workflow worker listening for jobs...");
