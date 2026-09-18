import "dotenv/config";
import express from "express";
import cors from "cors";
import { workflowsRouter } from "./routes/workflows";
import { executionsRouter } from "./routes/executions";

const app = express();
app.use(cors());
app.use(express.json());

app.get("/health", (_req, res) => res.json({ ok: true }));
app.use("/api/workflows", workflowsRouter);
app.use("/api/executions", executionsRouter);

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => {
  console.log(`Workflow Builder API listening on http://localhost:${port}`);
});
