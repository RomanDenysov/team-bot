import type { IncomingMessage } from "@repo/core/domain/types";
import type { ChatPort } from "@repo/core/ports";

export interface TelegramConfig {
  botToken: string;
  /** Maps internal roomId → Telegram chat id */
  resolveChatId: (roomId: string) => Promise<string | null>;
}

export function createTelegramChatPort(config: TelegramConfig): ChatPort {
  const baseUrl = `https://api.telegram.org/bot${config.botToken}`;

  return {
    async send(roomId, text, options) {
      const chatId = await config.resolveChatId(roomId);
      if (!chatId) {
        throw new Error(`No Telegram chat mapped for room ${roomId}`);
      }

      const response = await fetch(`${baseUrl}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          parse_mode: "HTML",
          ...(options?.replyToExternalMessageId
            ? { reply_to_message_id: Number(options.replyToExternalMessageId) }
            : {}),
        }),
      });

      if (!response.ok) {
        const body = await response.text();
        throw new Error(
          `Telegram send failed: ${response.status} ${body.slice(0, 200)}`
        );
      }
    },
  };
}

export interface TelegramUser {
  first_name?: string;
  id: number;
  is_bot?: boolean;
  last_name?: string;
  username?: string;
}

export interface TelegramChat {
  first_name?: string;
  id: number;
  last_name?: string;
  title?: string;
  type: string;
  username?: string;
}

export interface TelegramMessage {
  caption?: string;
  chat: TelegramChat;
  date: number;
  entities?: {
    type: string;
    offset: number;
    length: number;
    user?: TelegramUser;
  }[];
  from?: TelegramUser;
  message_id: number;
  reply_to_message?: TelegramMessage;
  text?: string;
}

export interface TelegramUpdate {
  edited_message?: TelegramMessage;
  message?: TelegramMessage;
  update_id: number;
}

export interface NormalizeTelegramInput {
  botUserId: number;
  botUsername?: string;
  participantId: string;
  resolveMentionParticipantIds?: (userIds: string[]) => Promise<string[]>;
  resolveReplyToMessageId?: (
    externalMessageId: string
  ) => Promise<string | null>;
  roomId: string;
  update: TelegramUpdate;
}

export async function normalizeTelegramUpdate(
  input: NormalizeTelegramInput
): Promise<IncomingMessage | null> {
  const message = input.update.message ?? input.update.edited_message;
  if (!message?.from || message.from.id === input.botUserId) {
    return null;
  }

  const text = (message.text ?? message.caption ?? "").trim();
  if (!text) {
    return null;
  }

  const mentionsBot =
    message.entities?.some((entity) => {
      if (entity.type !== "mention") {
        return false;
      }
      const mention = text.slice(entity.offset, entity.offset + entity.length);
      return (
        mention === `@${input.botUsername}` ||
        mention.toLowerCase() === `@${input.botUsername?.toLowerCase()}`
      );
    }) ?? false;

  const isReplyToBot = message.reply_to_message?.from?.id === input.botUserId;

  const replyToMessageId = message.reply_to_message
    ? ((await input.resolveReplyToMessageId?.(
        String(message.reply_to_message.message_id)
      )) ?? null)
    : null;

  const mentionedUserIds =
    message.entities
      ?.filter((entity) => entity.type === "text_mention" && entity.user)
      .map((entity) => String(entity.user?.id)) ?? [];

  const mentionsParticipantIds = input.resolveMentionParticipantIds
    ? await input.resolveMentionParticipantIds(mentionedUserIds)
    : [];

  return {
    roomId: input.roomId,
    participantId: input.participantId,
    externalMessageId: String(message.message_id),
    text,
    timestamp: new Date(message.date * 1000),
    mentionsBot,
    isReplyToBot,
    replyToMessageId,
    mentionsParticipantIds,
  };
}

export function displayNameFromTelegramUser(user: TelegramUser): string {
  const parts = [user.first_name, user.last_name].filter(Boolean);
  if (parts.length > 0) {
    return parts.join(" ");
  }
  return user.username ?? String(user.id);
}

export function displayNameFromTelegramChat(chat: TelegramChat): string {
  if (chat.title) {
    return chat.title;
  }

  if (chat.type === "private") {
    const parts = [chat.first_name, chat.last_name].filter(Boolean);
    if (parts.length > 0) {
      return parts.join(" ");
    }
    if (chat.username) {
      return `@${chat.username}`;
    }
  }

  return String(chat.id);
}
