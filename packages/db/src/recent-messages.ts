import type { StoredMessage } from "@repo/core/domain/types";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { Database } from "./client";
import { toStoredMessage } from "./message-mapper";
import { messages } from "./schema";

const DEFAULT_UNINDEXED_LIMIT = 500;

export async function loadUnindexedMessages(
  db: Database,
  roomId: string,
  limit = DEFAULT_UNINDEXED_LIMIT
): Promise<StoredMessage[]> {
  const rows = await db.query.messages.findMany({
    where: and(eq(messages.roomId, roomId), isNull(messages.indexedAt)),
    orderBy: asc(messages.timestamp),
    limit,
  });

  return rows.map(toStoredMessage);
}

export async function loadMessagesByIds(
  db: Database,
  ids: string[]
): Promise<StoredMessage[]> {
  if (ids.length === 0) {
    return [];
  }

  const rows = await db.query.messages.findMany({
    where: inArray(messages.id, ids),
    orderBy: asc(messages.timestamp),
  });

  return rows.map(toStoredMessage);
}

export async function loadRecentMessages(
  db: Database,
  roomId: string,
  limit = 50
): Promise<StoredMessage[]> {
  const rows = await db.query.messages.findMany({
    where: and(eq(messages.roomId, roomId), isNull(messages.indexedAt)),
    orderBy: asc(messages.timestamp),
    limit,
  });

  return rows.map(toStoredMessage);
}

/** Unindexed backlog plus reply-target context for disentanglement edges. */
export async function loadIndexingGraph(
  db: Database,
  roomId: string
): Promise<StoredMessage[]> {
  const backlog = await loadUnindexedMessages(db, roomId);
  const replyTargetIds = [
    ...new Set(
      backlog
        .map((message) => message.replyToMessageId)
        .filter((id): id is string => id !== null)
    ),
  ];

  const replyContext = await loadMessagesByIds(db, replyTargetIds);
  const byId = new Map<string, StoredMessage>();

  for (const message of [...replyContext, ...backlog]) {
    byId.set(message.id, message);
  }

  return [...byId.values()].sort(
    (a, b) => a.timestamp.getTime() - b.timestamp.getTime()
  );
}
