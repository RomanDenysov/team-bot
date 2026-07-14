import { randomBytes } from "node:crypto";
import type { BotRow, Database } from "@repo/db";
import {
  countRoomsForBot,
  deleteBot,
  getBotByExternalId,
  insertBot,
} from "@repo/db/bots";
import {
  deleteWebhook,
  getMe,
  setWebhook,
  TelegramApiError,
} from "../adapters/telegram-api";
import { env } from "../env";
import { usesTelegramWebhook } from "../telegram/delivery";
import { createBotTokenCrypto } from "./resolve";

export class BotLifecycleError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface SafeBotResponse {
  createdAt: Date;
  enabled: boolean;
  id: string;
  roomCount?: number;
  tokenSuffix: string | null;
  username: string | null;
}

function toSafeBot(bot: BotRow, roomCount?: number): SafeBotResponse {
  return {
    id: bot.id,
    username: bot.username,
    enabled: bot.enabled,
    tokenSuffix: bot.tokenSuffix,
    createdAt: bot.createdAt,
    ...(roomCount === undefined ? {} : { roomCount }),
  };
}

function tokenSuffixFromPlaintext(token: string): string {
  return token.length >= 4 ? token.slice(-4) : token;
}

function webhookUrl(botId: string): string {
  const base = env.PUBLIC_URL;
  if (!base) {
    throw new BotLifecycleError(
      503,
      "public_url_not_configured",
      "PUBLIC_URL is not configured"
    );
  }
  return `${base.replace(/\/$/, "")}/webhooks/telegram/${botId}`;
}

export async function createTelegramBot(
  db: Database,
  organizationId: string,
  plaintextToken: string
): Promise<SafeBotResponse> {
  if (env.NODE_ENV === "production" && !usesTelegramWebhook()) {
    throw new BotLifecycleError(
      503,
      "public_url_not_configured",
      "PUBLIC_URL is required in production"
    );
  }

  let me: Awaited<ReturnType<typeof getMe>>;
  try {
    me = await getMe(plaintextToken);
  } catch (error) {
    if (error instanceof TelegramApiError) {
      throw new BotLifecycleError(
        400,
        "invalid_token",
        "Telegram rejected this token"
      );
    }
    throw error;
  }

  const externalBotId = String(me.id);
  const existing = await getBotByExternalId(db, "telegram", externalBotId);
  if (existing) {
    throw new BotLifecycleError(
      409,
      "bot_already_exists",
      "This Telegram bot is already registered"
    );
  }

  const webhookSecret = randomBytes(32).toString("hex");
  const tokenCrypto = createBotTokenCrypto();
  const encryptedToken = tokenCrypto.encrypt(plaintextToken);

  const bot = await insertBot(db, {
    organizationId,
    source: "telegram",
    token: encryptedToken,
    externalBotId,
    username: me.username ?? null,
    webhookSecret,
    tokenSuffix: tokenSuffixFromPlaintext(plaintextToken),
    enabled: true,
  });

  if (!usesTelegramWebhook()) {
    try {
      await deleteWebhook(plaintextToken);
    } catch (error) {
      if (error instanceof TelegramApiError) {
        throw new BotLifecycleError(
          502,
          "webhook_delete_failed",
          `Failed to prepare polling: ${error.description}`
        );
      }
      throw error;
    }
    return toSafeBot(bot, 0);
  }

  try {
    await setWebhook(plaintextToken, {
      url: webhookUrl(bot.id),
      secret_token: webhookSecret,
    });
  } catch (error) {
    await deleteBot(db, bot.id);
    const message =
      error instanceof TelegramApiError
        ? `Failed to register webhook: ${error.description}`
        : "Failed to register webhook with Telegram";
    throw new BotLifecycleError(502, "webhook_setup_failed", message);
  }

  return toSafeBot(bot, 0);
}

export async function deleteTelegramBot(
  db: Database,
  bot: BotRow
): Promise<void> {
  const roomCount = await countRoomsForBot(db, bot.id);
  if (roomCount > 0) {
    throw new BotLifecycleError(
      409,
      "rooms_exist",
      `This bot has ${roomCount} room${roomCount === 1 ? "" : "s"}. Remove them first.`,
      { roomCount }
    );
  }

  if (bot.token) {
    const tokenCrypto = createBotTokenCrypto();
    const plaintextToken = tokenCrypto.decrypt(bot.token);
    try {
      await deleteWebhook(plaintextToken);
    } catch (error) {
      if (error instanceof TelegramApiError) {
        throw new BotLifecycleError(
          502,
          "webhook_delete_failed",
          `Failed to delete webhook: ${error.description}`
        );
      }
      throw error;
    }
  }

  await deleteBot(db, bot.id);
}

export { toSafeBot };
