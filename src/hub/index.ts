import type { Server as HttpServer } from "node:http";
import { serve } from "@hono/node-server";
import { createWriteupRepository } from "./repository/factory.js";
import { repositoryConfigFromEnv } from "./repository/config.js";
import { ChallengeAnalyzer } from "./services/analyzer.js";
import { AuthService, authConfigFromEnv } from "./services/auth.js";
import { CollabHub } from "./services/collab-hub.js";
import { createHub } from "./server.js";

export interface HubOptions {
  port: number;
}

export async function startHub(opts: HubOptions) {
  const authConfig = authConfigFromEnv();
  const auth = authConfig ? new AuthService(authConfig) : undefined;
  if (auth) {
    console.log("[hub] Auth enabled (GitHub OAuth + JWT)");
  } else if (process.env.ALLOW_ANONYMOUS_HUB === "true") {
    console.warn(
      "[hub] WARNING: anonymous mode -- /solves and /challenges/* are unauthenticated. " +
      "Set JWT_SECRET, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET to enable auth.",
    );
  } else {
    console.error(
      "[hub] Auth not configured. Set JWT_SECRET + GITHUB_CLIENT_ID + GITHUB_CLIENT_SECRET, " +
      "or set ALLOW_ANONYMOUS_HUB=true to opt into an open Hub. Refusing to start.",
    );
    process.exit(1);
  }

  const config = repositoryConfigFromEnv();
  const repository = await createWriteupRepository(config);
  console.log(`[hub] Using ${config.backend} writeup repository`);
  if (config.backend === "memory") console.warn("[hub] In-memory writeups do not persist across restarts");
  const analyzer = new ChallengeAnalyzer(null);
  const app = createHub({ repository, analyzer, auth });

  console.log(`[hub] Starting Hub API on port ${opts.port}...`);

  const server = serve({ fetch: app.fetch, port: opts.port }, (info) => {
    console.log(`[hub] Hub API listening on http://localhost:${info.port}`);
  }) as unknown as HttpServer;

  new CollabHub(server, auth ?? null);
  console.log("[hub] Collab WebSocket on ws://localhost:" + opts.port + "/ws/collab");
}

export { createHub } from "./server.js";
export type { HubDeps } from "./server.js";
