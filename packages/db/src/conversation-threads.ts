import { and, eq } from "drizzle-orm";
import type { Database } from "./client";
import { conversationThreads } from "./schema";

/** Upsert a conversation thread row; returns the DB-assigned thread id for chunks. */
export async function upsertConversationThread(
  db: Database,
  roomId: string,
  rootMessageId: string,
  messageIds: string[]
): Promise<string> {
  const existing = await db.query.conversationThreads.findFirst({
    where: and(
      eq(conversationThreads.roomId, roomId),
      eq(conversationThreads.rootMessageId, rootMessageId)
    ),
  });

  if (existing) {
    await db
      .update(conversationThreads)
      .set({ messageIds, updatedAt: new Date() })
      .where(eq(conversationThreads.id, existing.id));

    return existing.id;
  }

  const [row] = await db
    .insert(conversationThreads)
    .values({
      roomId,
      rootMessageId,
      messageIds,
    })
    .returning({ id: conversationThreads.id });

  if (!row) {
    throw new Error("Failed to create conversation thread");
  }

  return row.id;
}
