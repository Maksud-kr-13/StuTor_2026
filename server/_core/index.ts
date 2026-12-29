import "dotenv/config";
import express from "express";
import { createServer } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { registerStorageProxy } from "./storageProxy";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { createCorsMiddleware } from "./cors";
import { clearLegacySessionCookie } from "./cookies";
import { registerMessagePushRoutes } from "../message-push";
import { registerTargetedLearningPushRoutes } from "../targeted-learning-push";
import { registerConnectionPushRoutes } from "../connection-push";
import { API_FORM_BODY_LIMIT, API_JSON_BODY_LIMIT, API_FORM_PARAMETER_LIMIT } from "./request-limits";

async function startServer() {
  const app = express();
  const server = createServer(app);

  app.use(createCorsMiddleware());
  app.use(clearLegacySessionCookie());

  // File attachments bypass this API and upload directly to object storage.
  // These parsers handle only application metadata, not binary payloads.
  app.use(express.json({ limit: API_JSON_BODY_LIMIT }));
  app.use(express.urlencoded({ limit: API_FORM_BODY_LIMIT, extended: true, parameterLimit: API_FORM_PARAMETER_LIMIT }));

  registerStorageProxy(app);
  registerOAuthRoutes(app);
  registerMessagePushRoutes(app);
  registerTargetedLearningPushRoutes(app);
  registerConnectionPushRoutes(app);

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, timestamp: Date.now() });
  });

  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    }),
  );

  const port = Number.parseInt(process.env.PORT || "3000", 10);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, () => {
      server.removeListener("error", reject);
      resolve();
    });
  });
  console.log(`[api] server listening on port ${port}`);
}

startServer().catch((error: unknown) => {
  const errorCode =
    typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
      ? error.code
      : "STARTUP_FAILURE";
  console.error(`[api] server failed to start (${errorCode})`);
  process.exitCode = 1;
});
