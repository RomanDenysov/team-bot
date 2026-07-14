import type { Room } from "@repo/core/domain/types";
import { handleMessage } from "@repo/core/flow/pipeline";
import {
  displayNameFromTelegramChat,
  displayNameFromTelegramUser,
  normalizeTelegramUpdate,
  type TelegramUpdate,
} from "../adapters/telegram";
import type { ResolvedTelegramBot } from "../bots/resolve";
import type { AppContext } from "../composition";

async function resolveTelegramRoom(
  ctx: AppContext,
  bot: ResolvedTelegramBot,
  externalThreadId: string,
  chatTitle: string
): Promise<Room> {
  const store = ctx.deps?.store;
  if (!store) {
    throw new Error("store_not_configured");
  }

  const room =
    (await store.resolveRoom(bot.id, externalThreadId)) ??
    (await store.createRoom({
      organizationId: bot.organizationId,
      botId: bot.id,
      chatTitle,
      enabled: false,
      externalThreadId,
      source: "telegram",
      mode: "ambient",
      config: {
        entitySchemas: ["shopping-list@1"],
        extractionStakes: "low",
      },
    }));

  ctx.roomChatMap.set(room.id, externalThreadId);
  ctx.roomCache.set(room.id, room);
  return room;
}

export async function processTelegramWebhook(
  ctx: AppContext,
  bot: ResolvedTelegramBot,
  update: TelegramUpdate
): Promise<Record<string, unknown>> {
  const deps = ctx.deps;
  const store = deps?.store;
  if (!(deps && store)) {
    throw new Error("store_not_configured");
  }

  const message = update.message ?? update.edited_message;
  if (!(message?.from && message.chat)) {
    return { ok: true, skipped: "unsupported_update" };
  }

  if (update.edited_message) {
    return { ok: true, skipped: "edited_message_deferred" };
  }

  const externalThreadId = String(message.chat.id);
  const chatTitle = displayNameFromTelegramChat(message.chat);
  const room = await resolveTelegramRoom(
    ctx,
    bot,
    externalThreadId,
    chatTitle
  );

  if (!room.enabled) {
    return { ok: true };
  }

  const participant = await store.upsertParticipant(
    room.id,
    String(message.from.id),
    displayNameFromTelegramUser(message.from)
  );

  const incoming = await normalizeTelegramUpdate({
    update,
    roomId: room.id,
    participantId: participant.id,
    botUserId: bot.botUserId,
    botUsername: bot.botUsername,
    resolveReplyToMessageId: async (externalMessageId) => {
      const stored = await store.resolveMessageByExternalId(
        room.id,
        externalMessageId
      );
      return stored?.id ?? null;
    },
    resolveMentionParticipantIds: async (externalUserIds) => {
      const ids: string[] = [];
      for (const externalUserId of externalUserIds) {
        const resolved = await store.resolveParticipant(
          room.id,
          externalUserId
        );
        if (resolved) {
          ids.push(resolved.id);
        }
      }
      return ids;
    },
  });

  if (!incoming) {
    return { ok: true, skipped: "no_message" };
  }

  const alreadySeen = await store.seenBefore(
    room.id,
    incoming.externalMessageId
  );
  if (alreadySeen) {
    return { ok: true, duplicate: true };
  }

  await handleMessage(incoming, room, deps);

  const refreshed = (await store.resolveRoom(bot.id, externalThreadId)) ?? room;
  ctx.roomCache.set(refreshed.id, refreshed);

  return { ok: true };
}
