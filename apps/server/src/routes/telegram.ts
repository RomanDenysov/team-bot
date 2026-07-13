import { Hono } from "hono";
import type { TelegramUpdate } from "../adapters/telegram";
import type { AppContext } from "../composition";
import { env } from "../env";
import { processTelegramWebhook } from "./telegram-handler";

export function createTelegramRoutes(ctx: AppContext) {
  const app = new Hono();

  app.post("/webhooks/telegram", async (c) => {
    if (!ctx.deps?.store) {
      return c.json({ error: "server_not_configured" }, 503);
    }

    const secret = c.req.header("X-Telegram-Bot-Api-Secret-Token");
    if (env.TELEGRAM_WEBHOOK_SECRET && secret !== env.TELEGRAM_WEBHOOK_SECRET) {
      return c.json({ error: "unauthorized" }, 401);
    }

    let update: TelegramUpdate;
    try {
      update = (await c.req.json()) as TelegramUpdate;
    } catch {
      return c.json({ error: "invalid_json" }, 400);
    }

    const result = await processTelegramWebhook(ctx, update);
    return c.json(result);
  });

  return app;
}
