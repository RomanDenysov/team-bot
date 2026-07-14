import { getBotById } from "@repo/db";
import { Hono } from "hono";
import type { TelegramUpdate } from "../adapters/telegram";
import {
  createBotTokenCrypto,
  ensureDevTelegramBot,
  resolveBotToken,
} from "../bots/resolve";
import type { AppContext } from "../composition";
import { env } from "../env";
import { processTelegramWebhook } from "./telegram-handler";

async function parseTelegramUpdate(c: {
  req: { json: () => Promise<unknown> };
}): Promise<TelegramUpdate | Response> {
  try {
    return (await c.req.json()) as TelegramUpdate;
  } catch {
    return new Response(JSON.stringify({ error: "invalid_json" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
}

function unauthorized() {
  return new Response(JSON.stringify({ error: "unauthorized" }), {
    status: 401,
    headers: { "Content-Type": "application/json" },
  });
}

export function createTelegramRoutes(ctx: AppContext) {
  const app = new Hono();

  app.post("/webhooks/telegram/:botId", async (c) => {
    if (!(ctx.db && ctx.deps?.store)) {
      return c.json({ error: "server_not_configured" }, 503);
    }

    const update = await parseTelegramUpdate(c);
    if (update instanceof Response) {
      return update;
    }

    const botId = c.req.param("botId");
    const row = await getBotById(ctx.db, botId);
    if (!row?.enabled) {
      return c.json({ error: "not_found" }, 404);
    }

    const secret = c.req.header("X-Telegram-Bot-Api-Secret-Token");
    if (row.webhookSecret && secret !== row.webhookSecret) {
      return unauthorized();
    }

    const tokenCrypto = createBotTokenCrypto();
    let token: string;
    try {
      token = resolveBotToken(row, tokenCrypto.decrypt);
    } catch {
      return c.json({ error: "server_not_configured" }, 503);
    }

    const result = await processTelegramWebhook(
      ctx,
      {
        id: row.id,
        organizationId: row.organizationId,
        token,
        webhookSecret: row.webhookSecret,
        botUserId: Number(row.externalBotId ?? 0),
        botUsername: row.username ?? undefined,
      },
      update
    );
    return c.json(result);
  });

  app.post("/webhooks/telegram", async (c) => {
    if (env.NODE_ENV === "production") {
      return c.json({ error: "not_found" }, 404);
    }

    if (!(ctx.db && ctx.deps?.store)) {
      return c.json({ error: "server_not_configured" }, 503);
    }

    const update = await parseTelegramUpdate(c);
    if (update instanceof Response) {
      return update;
    }

    const secret = c.req.header("X-Telegram-Bot-Api-Secret-Token");
    if (env.TELEGRAM_WEBHOOK_SECRET && secret !== env.TELEGRAM_WEBHOOK_SECRET) {
      return unauthorized();
    }

    const tokenCrypto = createBotTokenCrypto();
    let bot: Awaited<ReturnType<typeof ensureDevTelegramBot>>;
    try {
      bot = await ensureDevTelegramBot(
        ctx.db,
        tokenCrypto.encrypt,
        tokenCrypto.decrypt
      );
    } catch {
      return c.json({ error: "server_not_configured" }, 503);
    }

    const result = await processTelegramWebhook(ctx, bot, update);
    return c.json(result);
  });

  return app;
}
