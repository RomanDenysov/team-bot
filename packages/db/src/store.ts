import {
  normalizeRoomConfig,
  type Participant,
  type Room,
} from "@repo/core/domain/types";
import type { StorePort } from "@repo/core/ports";
import { and, eq } from "drizzle-orm";
import type { Database } from "./client";
import { toStoredMessage } from "./message-mapper";
import { messages, participants, rooms } from "./schema";

type RoomRow = typeof rooms.$inferSelect;
type ParticipantRow = typeof participants.$inferSelect;

function toParticipant(row: ParticipantRow): Participant {
  return {
    id: row.id,
    roomId: row.roomId,
    externalUserId: row.externalUserId,
    displayName: row.displayName,
  };
}

function toRoom(row: RoomRow): Room {
  return {
    id: row.id,
    organizationId: row.organizationId,
    botId: row.botId,
    chatTitle: row.chatTitle,
    enabled: row.enabled,
    externalThreadId: row.externalThreadId,
    source: row.source,
    mode: row.mode,
    config: normalizeRoomConfig(row.config),
  };
}

export function createStore(db: Database): StorePort {
  return {
    async createRoom(input) {
      const [row] = await db
        .insert(rooms)
        .values({
          organizationId: input.organizationId,
          botId: input.botId,
          chatTitle: input.chatTitle ?? null,
          enabled: input.enabled,
          externalThreadId: input.externalThreadId,
          source: input.source,
          mode: input.mode,
          config: normalizeRoomConfig(input.config),
        })
        .returning();

      if (!row) {
        throw new Error("Failed to create room");
      }

      return toRoom(row);
    },

    async resolveRoom(botId, externalThreadId) {
      const row = await db.query.rooms.findFirst({
        where: and(
          eq(rooms.botId, botId),
          eq(rooms.externalThreadId, externalThreadId)
        ),
      });

      return row ? toRoom(row) : null;
    },

    async saveMessage(msg) {
      const [row] = await db
        .insert(messages)
        .values({
          roomId: msg.roomId,
          participantId: msg.participantId,
          externalMessageId: msg.externalMessageId,
          text: msg.text,
          isReplyToBot: msg.isReplyToBot,
          mentionsBot: msg.mentionsBot,
          replyToMessageId: msg.replyToMessageId,
          mentionsParticipantIds: msg.mentionsParticipantIds,
          timestamp: new Date(msg.timestamp),
        })
        .returning();

      if (!row) {
        throw new Error("Failed to save message");
      }

      return toStoredMessage(row);
    },

    async markNoise(messageId) {
      await db
        .update(messages)
        .set({ isNoise: true, indexedAt: new Date() })
        .where(eq(messages.id, messageId));
    },

    async seenBefore(roomId, externalMessageId) {
      const row = await db.query.messages.findFirst({
        where: and(
          eq(messages.roomId, roomId),
          eq(messages.externalMessageId, externalMessageId)
        ),
        columns: { id: true },
      });

      return row !== undefined;
    },

    async resolveParticipant(roomId, externalUserId) {
      const row = await db.query.participants.findFirst({
        where: and(
          eq(participants.roomId, roomId),
          eq(participants.externalUserId, externalUserId)
        ),
      });

      return row ? toParticipant(row) : null;
    },

    async upsertParticipant(roomId, externalUserId, displayName) {
      const existing = await db.query.participants.findFirst({
        where: and(
          eq(participants.roomId, roomId),
          eq(participants.externalUserId, externalUserId)
        ),
      });

      if (existing) {
        if (existing.displayName !== displayName) {
          const [row] = await db
            .update(participants)
            .set({ displayName })
            .where(eq(participants.id, existing.id))
            .returning();

          if (!row) {
            throw new Error("Failed to update participant");
          }

          return toParticipant(row);
        }

        return toParticipant(existing);
      }

      const [row] = await db
        .insert(participants)
        .values({ roomId, externalUserId, displayName })
        .returning();

      if (!row) {
        throw new Error("Failed to create participant");
      }

      return toParticipant(row);
    },

    async resolveMessageByExternalId(roomId, externalMessageId) {
      const row = await db.query.messages.findFirst({
        where: and(
          eq(messages.roomId, roomId),
          eq(messages.externalMessageId, externalMessageId)
        ),
      });

      return row ? toStoredMessage(row) : null;
    },
  };
}
