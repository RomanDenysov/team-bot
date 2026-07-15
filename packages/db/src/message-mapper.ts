import type { StoredMessage } from "@repo/core/domain/types";
import type { MessageRow } from "./schema-types";

export function toStoredMessage(row: MessageRow): StoredMessage {
  return {
    id: row.id,
    roomId: row.roomId,
    participantId: row.participantId,
    externalMessageId: row.externalMessageId,
    text: row.text,
    isReplyToBot: row.isReplyToBot,
    mentionsBot: row.mentionsBot,
    replyToMessageId: row.replyToMessageId,
    mentionsParticipantIds: row.mentionsParticipantIds,
    isNoise: row.isNoise,
    indexedAt: row.indexedAt?.getTime() ?? null,
    timestamp: row.timestamp.getTime(),
  };
}

export function toDisentangleMessage(message: StoredMessage) {
  return {
    id: message.id,
    participantId: message.participantId,
    text: message.text,
    timestamp: message.timestamp,
    replyToMessageId: message.replyToMessageId,
    mentionsParticipantIds: message.mentionsParticipantIds,
  };
}
