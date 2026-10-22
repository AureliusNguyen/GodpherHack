import { Hono } from "hono";
import { randomUUID } from "node:crypto";
import type { WriteupRepository } from "../repository/types.js";
import { ANALYZER_VERSION } from "../services/analyzer.js";

export function healthRoutes(repository: WriteupRepository) {
  const app = new Hono();
  const instanceId = randomUUID();

  app.get("/health", (c) => {
    return c.json({
      status: "ok",
      analyzerVersion: ANALYZER_VERSION,
      indexGeneration: repository.getIndexGeneration(),
      indexRevision: `${instanceId}:${repository.getIndexGeneration()}`,
    });
  });

  return app;
}
