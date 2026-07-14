import type { ChatPort } from "@repo/core/ports";
import type { Database } from "@repo/db";
import { rooms } from "@repo/db/schema";
import { eq } from "drizzle-orm";
import { resolveBotToken } from "../bots/resolve";

interface DynamicTelegramChatConfig {
  db: Database;
  decrypt: (stored: string) => string;
  resolveChatId: (roomId: string) => Promise<string | null>;
}

export function createDynamicTelegramChatPort(
  config: DynamicTelegramChatConfig
): ChatPort {
  return {
    async send(roomId, text, options) {
      const room = await config.db.query.rooms.findFirst({
        where: eq(rooms.id, roomId),
        with: { bot: true },
      });

      if (!room?.bot?.token) {
        throw new Error(`No bot token configured for room ${roomId}`);
      }

      const token = resolveBotToken(room.bot, config.decrypt);
      const chatId =
        (await config.resolveChatId(roomId)) ?? room.externalThreadId;
      const baseUrl = `https://api.telegram.org/bot${token}`;
      const response = await fetch(`${baseUrl}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          reply_to_message_id: options?.replyToExternalMessageId,
        }),
      });

      if (!response.ok) {
        const body = await response.text();
        throw new Error(`Telegram send failed (${response.status}): ${body}`);
      }
    },
  };
}
