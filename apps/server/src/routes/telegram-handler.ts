import type { Room } from "@repo/core/domain/types";
import { handleMessage } from "@repo/core/flow/pipeline";
import {
  displayNameFromTelegramUser,
  normalizeTelegramUpdate,
  type TelegramUpdate,
} from "../adapters/telegram";
import type { AppContext } from "../composition";
import { env } from "../env";

function resolveBotCredentials(): {
  botUserId: number;
  botUsername: string | undefined;
} {
  return {
    botUserId:
      env.TELEGRAM_BOT_USER_ID ?? Number(process.env.TELEGRAM_BOT_USER_ID ?? 0),
    botUsername: env.TELEGRAM_BOT_USERNAME ?? process.env.TELEGRAM_BOT_USERNAME,
  };
}

async function resolveTelegramRoom(
  ctx: AppContext,
  externalThreadId: string
): Promise<Room> {
  const store = ctx.deps?.store;
  if (!store) {
    throw new Error("store_not_configured");
  }

  const room =
    (await store.resolveRoom("telegram", externalThreadId)) ??
    (await store.createRoom({
      accountId: env.DEFAULT_ACCOUNT_ID,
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
  let room = await resolveTelegramRoom(ctx, externalThreadId);
  const { botUserId, botUsername } = resolveBotCredentials();

  const participant = await store.upsertParticipant(
    room.id,
    String(message.from.id),
    displayNameFromTelegramUser(message.from)
  );

  const incoming = await normalizeTelegramUpdate({
    update,
    roomId: room.id,
    participantId: participant.id,
    botUserId,
    botUsername,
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

  room = (await store.resolveRoom("telegram", externalThreadId)) ?? room;
  ctx.roomCache.set(room.id, room);

  return { ok: true };
}
