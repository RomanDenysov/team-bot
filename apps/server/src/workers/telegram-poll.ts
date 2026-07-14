import { listEnabledTelegramBots } from "@repo/db";
import { deleteWebhook, getUpdates } from "../adapters/telegram-api";
import { createBotTokenCrypto, resolveBotToken } from "../bots/resolve";
import type { AppContext } from "../composition";
import { processTelegramWebhook } from "../routes/telegram-handler";

const POLL_ALLOWED_UPDATES = ["message", "edited_message"];

export function startTelegramPolling(ctx: AppContext): void {
  if (!(ctx.db && ctx.deps)) {
    return;
  }

  const offsets = new Map<string, number>();
  const tokenCrypto = createBotTokenCrypto();
  const db = ctx.db;

  async function pollBot(botId: string, token: string, row: {
    id: string;
    organizationId: string;
    externalBotId: string | null;
    username: string | null;
    webhookSecret: string | null;
  }) {
    const updates = await getUpdates(token, {
      offset: offsets.get(botId),
      timeout: 25,
      allowed_updates: POLL_ALLOWED_UPDATES,
    });

    for (const update of updates) {
      await processTelegramWebhook(ctx, {
        id: row.id,
        organizationId: row.organizationId,
        token,
        webhookSecret: row.webhookSecret,
        botUserId: Number(row.externalBotId ?? 0),
        botUsername: row.username ?? undefined,
      }, update);
      offsets.set(botId, update.update_id + 1);
    }
  }

  async function preparePolling() {
    const bots = await listEnabledTelegramBots(db);
    for (const row of bots) {
      if (!row.token) {
        continue;
      }
      try {
        const token = resolveBotToken(row, tokenCrypto.decrypt);
        await deleteWebhook(token);
      } catch (error) {
        console.warn("[telegram-poll] deleteWebhook failed", row.id, error);
      }
    }
  }

  async function loop() {
    while (true) {
      try {
        const bots = await listEnabledTelegramBots(db);
        if (bots.length === 0) {
          await Bun.sleep(2000);
          continue;
        }

        for (const row of bots) {
          if (!row.token) {
            continue;
          }

          try {
            const token = resolveBotToken(row, tokenCrypto.decrypt);
            await pollBot(row.id, token, row);
          } catch (error) {
            console.warn("[telegram-poll] bot error", row.id, error);
          }
        }
      } catch (error) {
        console.warn("[telegram-poll] loop error", error);
        await Bun.sleep(5000);
      }
    }
  }

  console.info(
    "[telegram] long polling enabled (PUBLIC_URL not set or localhost)"
  );
  void preparePolling().then(() => loop());
}
