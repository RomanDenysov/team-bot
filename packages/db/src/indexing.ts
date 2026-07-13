import type { StoredChunk, StoredMessage } from "@repo/core/domain/types";
import {
  buildThreadText,
  shouldIndexThread,
  splitIntoChunks,
} from "@repo/core/flow/chunking";
import { disentangleTier1 } from "@repo/core/flow/disentangle";
import type { EmbeddingPort, IndexingPort } from "@repo/core/ports";
import { eq, inArray } from "drizzle-orm";
import type { Database } from "./client";
import { upsertConversationThread } from "./conversation-threads";
import { toDisentangleMessage } from "./message-mapper";
import { loadIndexingGraph, loadMessagesByIds } from "./recent-messages";
import { chunks, messages } from "./schema";

type ChunkRow = typeof chunks.$inferSelect;

function toStoredChunk(row: ChunkRow): StoredChunk {
  return {
    id: row.id,
    roomId: row.roomId,
    conversationThreadId: row.conversationThreadId,
    chunkIndex: row.chunkIndex,
    text: row.text,
    messageIds: row.messageIds,
  };
}

function messagesForThread(
  allMessages: StoredMessage[],
  messageIds: string[]
): StoredMessage[] {
  const idSet = new Set(messageIds);
  return allMessages.filter((message) => idSet.has(message.id));
}

async function loadCompleteThreadMessages(
  db: Database,
  roomId: string,
  threadMessageIds: string[]
): Promise<StoredMessage[]> {
  const known = await loadMessagesByIds(db, threadMessageIds);
  const knownIds = new Set(known.map((message) => message.id));
  const missing = threadMessageIds.filter((id) => !knownIds.has(id));

  if (missing.length > 0) {
    throw new Error(
      `Thread references missing messages in room ${roomId}: ${missing.join(", ")}`
    );
  }

  return known.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
}

async function replaceThreadChunks(
  db: Database,
  embedding: EmbeddingPort,
  roomId: string,
  conversationThreadId: string,
  threadMessages: StoredMessage[],
  chunkTexts: string[],
  messageIdsToMark: string[]
): Promise<StoredChunk[]> {
  if (chunkTexts.length === 0) {
    return db.transaction(async (tx) => {
      await tx
        .delete(chunks)
        .where(eq(chunks.conversationThreadId, conversationThreadId));

      if (messageIdsToMark.length > 0) {
        await tx
          .update(messages)
          .set({ indexedAt: new Date() })
          .where(inArray(messages.id, messageIdsToMark));
      }

      return [];
    });
  }

  const vectors = await embedding.embed(chunkTexts);

  return db.transaction(async (tx) => {
    await tx
      .delete(chunks)
      .where(eq(chunks.conversationThreadId, conversationThreadId));

    const rows = await tx
      .insert(chunks)
      .values(
        chunkTexts.map((text, chunkIndex) => {
          const vector = vectors[chunkIndex];
          if (!vector) {
            throw new Error(`Missing embedding for chunk ${chunkIndex}`);
          }

          return {
            roomId,
            conversationThreadId,
            chunkIndex,
            text,
            embedding: vector,
            messageIds: threadMessages.map((item) => item.id),
          };
        })
      )
      .returning();

    if (messageIdsToMark.length > 0) {
      await tx
        .update(messages)
        .set({ indexedAt: new Date() })
        .where(inArray(messages.id, messageIdsToMark));
    }

    return rows.map(toStoredChunk);
  });
}

export function createIndexing(
  db: Database,
  embedding: EmbeddingPort
): IndexingPort {
  return {
    async indexMessage(message: StoredMessage): Promise<StoredChunk[]> {
      const graphMessages = await loadIndexingGraph(db, message.roomId);
      const unindexedIds = new Set(
        graphMessages
          .filter((item) => item.indexedAt === null)
          .map((item) => item.id)
      );

      if (unindexedIds.size === 0) {
        return [];
      }

      const threads = disentangleTier1(graphMessages.map(toDisentangleMessage));
      const indexed: StoredChunk[] = [];

      for (const thread of threads) {
        const threadMessages = messagesForThread(
          graphMessages,
          thread.messageIds
        );
        const unindexedInThread = threadMessages.filter((item) =>
          unindexedIds.has(item.id)
        );

        if (unindexedInThread.length === 0) {
          continue;
        }

        if (!shouldIndexThread(threadMessages, message.id)) {
          continue;
        }

        const completeThreadMessages = await loadCompleteThreadMessages(
          db,
          message.roomId,
          thread.messageIds
        );
        const chunkTexts = splitIntoChunks(
          buildThreadText(completeThreadMessages)
        );

        const conversationThreadId = await upsertConversationThread(
          db,
          message.roomId,
          thread.rootMessageId,
          thread.messageIds
        );

        const storedChunks = await replaceThreadChunks(
          db,
          embedding,
          message.roomId,
          conversationThreadId,
          completeThreadMessages,
          chunkTexts,
          unindexedInThread.map((item) => item.id)
        );

        indexed.push(...storedChunks);
      }

      return indexed;
    },

    async indexThread(
      roomId: string,
      rootMessageId: string,
      messageIds: string[]
    ): Promise<StoredChunk[]> {
      const completeThreadMessages = await loadCompleteThreadMessages(
        db,
        roomId,
        messageIds
      );

      const chunkTexts = splitIntoChunks(
        buildThreadText(completeThreadMessages)
      );
      const conversationThreadId = await upsertConversationThread(
        db,
        roomId,
        rootMessageId,
        messageIds
      );

      return replaceThreadChunks(
        db,
        embedding,
        roomId,
        conversationThreadId,
        completeThreadMessages,
        chunkTexts,
        messageIds
      );
    },
  };
}
