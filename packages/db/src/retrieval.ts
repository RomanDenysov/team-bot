import type { RetrievedContext } from "@repo/core/domain/types";
import type { RetrievalPort } from "@repo/core/ports";
import { and, cosineDistance, desc, eq, sql } from "drizzle-orm";
import type { Database } from "./client";
import { loadRecentMessages } from "./recent-messages";
import { chunks, entities } from "./schema";

function toEntityRef(row: typeof entities.$inferSelect) {
  return {
    id: row.id,
    entityType: row.entityType,
    data: row.data,
    status: row.status,
  };
}

function dedupeChunks<
  T extends {
    id: string;
    conversationThreadId: string;
    messageIds: string[];
    text: string;
    score: number;
  },
>(rows: T[]): T[] {
  const seenThreadIds = new Set<string>();
  const seenMessageIds = new Set<string>();
  const deduped: T[] = [];

  for (const row of rows) {
    if (seenThreadIds.has(row.conversationThreadId)) {
      continue;
    }

    const overlaps = row.messageIds.some((id) => seenMessageIds.has(id));
    if (overlaps) {
      continue;
    }

    seenThreadIds.add(row.conversationThreadId);
    for (const id of row.messageIds) {
      seenMessageIds.add(id);
    }
    deduped.push(row);
  }

  return deduped;
}

export function createRetrieval(db: Database): RetrievalPort {
  return {
    async retrieve(
      roomId: string,
      queryEmbedding: number[],
      limit: number
    ): Promise<RetrievedContext> {
      const similarity = sql<number>`1 - (${cosineDistance(
        chunks.embedding,
        queryEmbedding
      )})`;

      const chunkRows = await db
        .select({
          id: chunks.id,
          conversationThreadId: chunks.conversationThreadId,
          text: chunks.text,
          messageIds: chunks.messageIds,
          score: similarity,
        })
        .from(chunks)
        .where(eq(chunks.roomId, roomId))
        .orderBy(desc(similarity))
        .limit(limit * 3);

      const deduped = dedupeChunks(chunkRows).slice(0, limit);

      const entityRows = await db.query.entities.findMany({
        where: and(eq(entities.roomId, roomId), eq(entities.status, "active")),
      });

      const recentMessages = await loadRecentMessages(db, roomId);

      return {
        chunks: deduped.map((row) => ({
          id: row.id,
          conversationThreadId: row.conversationThreadId,
          text: row.text,
          messageIds: row.messageIds,
          score: row.score,
        })),
        entities: entityRows.map(toEntityRef),
        recentMessages,
      };
    },
  };
}
