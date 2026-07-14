import type { BotRow, Database } from "@repo/db";
import { getEnabledBotById } from "@repo/db";
import { bots } from "@repo/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { createBotTokenCipher } from "../crypto/bot-token";
import { env } from "../env";

export interface ResolvedTelegramBot {
  botUserId: number;
  botUsername: string | undefined;
  id: string;
  organizationId: string;
  token: string;
  webhookSecret: string | null;
}

function toResolvedTelegramBot(
  row: BotRow,
  token: string
): ResolvedTelegramBot {
  return {
    id: row.id,
    organizationId: row.organizationId,
    token,
    webhookSecret: row.webhookSecret,
    botUserId: Number(row.externalBotId ?? 0),
    botUsername: row.username ?? undefined,
  };
}

export function resolveBotToken(
  row: BotRow,
  decrypt: (stored: string) => string
): string {
  if (!row.token) {
    throw new Error("bot_token_missing");
  }
  return decrypt(row.token);
}

export async function loadTelegramBotById(
  db: Database,
  botId: string,
  decrypt: (stored: string) => string
): Promise<ResolvedTelegramBot | null> {
  const row = await getEnabledBotById(db, botId);
  if (row?.source !== "telegram") {
    return null;
  }

  return toResolvedTelegramBot(row, resolveBotToken(row, decrypt));
}

export async function ensureDevTelegramBot(
  db: Database,
  encrypt: (plaintext: string) => string,
  decrypt: (stored: string) => string
): Promise<ResolvedTelegramBot> {
  const token = env.TELEGRAM_BOT_TOKEN;
  const botUserId = env.TELEGRAM_BOT_USER_ID;
  if (!(token && botUserId)) {
    throw new Error("dev_telegram_bot_not_configured");
  }

  await db.execute(sql`
    INSERT INTO auth_organizations (id, name, slug, created_at)
    VALUES (${env.DEFAULT_ORGANIZATION_ID}, ${env.DEFAULT_ORGANIZATION_ID}, ${env.DEFAULT_ORGANIZATION_ID}, now())
    ON CONFLICT (id) DO NOTHING
  `);

  const externalBotId = String(botUserId);
  const existing = await db.query.bots.findFirst({
    where: and(
      eq(bots.organizationId, env.DEFAULT_ORGANIZATION_ID),
      eq(bots.source, "telegram"),
      eq(bots.externalBotId, externalBotId)
    ),
  });

  if (existing) {
    return toResolvedTelegramBot(existing, resolveBotToken(existing, decrypt));
  }

  const [row] = await db
    .insert(bots)
    .values({
      organizationId: env.DEFAULT_ORGANIZATION_ID,
      source: "telegram",
      token: encrypt(token),
      externalBotId,
      username: env.TELEGRAM_BOT_USERNAME,
      webhookSecret: env.TELEGRAM_WEBHOOK_SECRET,
      enabled: true,
    })
    .returning();

  if (!row) {
    throw new Error("failed_to_create_dev_bot");
  }

  return toResolvedTelegramBot(row, token);
}

export function createBotTokenCrypto() {
  return createBotTokenCipher(env.BOT_TOKEN_ENCRYPTION_KEY);
}
