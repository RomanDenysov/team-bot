import { createAuth } from "@repo/auth";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { createAppContext } from "./composition";
import { warmupEmbedding } from "./embedding";
import { env } from "./env";
import { createApiRoutes, mountAuthRoutes } from "./routes/api";
import { createCompactionRoutes } from "./routes/compaction";
import { createHealthRoutes } from "./routes/health";
import { createTelegramRoutes } from "./routes/telegram";
import { startTelegramPolling } from "./workers/telegram-poll";
import { usesTelegramWebhook } from "./telegram/delivery";

const ctx = createAppContext();
const app = new Hono();

const trustedOrigins = [
  env.WEB_APP_URL ?? "http://localhost:3000",
  "http://localhost:3000",
  "http://localhost:3001",
];

const auth =
  ctx.db && env.BETTER_AUTH_SECRET
    ? createAuth({
        db: ctx.db,
        secret: env.BETTER_AUTH_SECRET,
        baseURL: env.BETTER_AUTH_URL ?? `http://localhost:${env.PORT}`,
        trustedOrigins,
        allowSignUp: env.AUTH_ALLOW_SIGN_UP,
      })
    : null;

app.use(
  "*",
  cors({
    origin: trustedOrigins,
    credentials: true,
  })
);

mountAuthRoutes(app, auth);

app.get("/", (c) => c.json({ ok: true, service: "team-bot-server" }));

app.route("/", createHealthRoutes(ctx));
app.route("/", createTelegramRoutes(ctx));
app.route("/", createCompactionRoutes(ctx));
app.route("/", createApiRoutes(ctx, auth));

warmupEmbedding().catch(() => {
  // warmup errors are logged in embedding.ts
});

if (!usesTelegramWebhook()) {
  startTelegramPolling(ctx);
}

export default {
  port: env.PORT,
  fetch: app.fetch,
};

export { resolveRoomById } from "./composition";
export { ctx };
