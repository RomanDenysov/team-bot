import type { Room } from "@repo/core/domain/types";
import { buildThreadText } from "@repo/core/flow/chunking";
import type {
  EntityPort,
  ExtractionPort,
  IndexingPort,
  ProgressPort,
  StorePort,
} from "@repo/core/ports";
import type { BufferPort, BufferWorkItem } from "@repo/core/ports/buffer";
import type { Database } from "@repo/db";
import { loadMessagesByIds } from "@repo/db";

export interface CompactionDeps {
  buffer: BufferPort;
  db: Database;
  entities?: EntityPort;
  extraction?: ExtractionPort;
  indexing: IndexingPort;
  progress?: ProgressPort;
  resolveRoom: (roomId: string) => Promise<Room | null>;
  store: StorePort;
}

export async function runCompactionBatch(
  deps: CompactionDeps,
  limit = 5
): Promise<number> {
  const workItems = await deps.buffer.claimDueWork(limit);
  let processed = 0;

  for (const item of workItems) {
    const startedAt = Date.now();
    try {
      const result = await compactWorkItem(deps, item);
      await deps.buffer.acknowledge(item.workId, item.leaseToken);
      processed += 1;

      await deps.progress?.emit(item.roomId, "compaction_complete", {
        workId: item.workId,
        closureReason: result.closureReason,
        messageCount: item.messageIds.length,
        chunkCount: result.chunkCount,
        durationMs: Date.now() - startedAt,
        bufferAgeMs: result.bufferAgeMs,
      });
    } catch (error) {
      console.error(`Compaction failed for ${item.workId}`, error);
      await deps.buffer.release(item.workId, item.leaseToken);
    }
  }

  if (deps.buffer.broom) {
    const requeued = await deps.buffer.broom();
    if (requeued > 0) {
      await deps.progress?.emit("system", "compaction_broom", { requeued });
    }
  }

  return processed;
}

async function compactWorkItem(
  deps: CompactionDeps,
  item: BufferWorkItem
): Promise<{
  bufferAgeMs: number;
  chunkCount: number;
  closureReason: "silence" | "size" | "manual";
}> {
  const messages = await loadMessagesByIds(deps.db, item.messageIds);
  const transcript = buildThreadText(messages);
  const bufferAgeMs =
    messages.length > 0
      ? Date.now() -
        Math.min(...messages.map((message) => message.timestamp.getTime()))
      : 0;
  const closureReason =
    transcript.length >= 8000 ? ("size" as const) : ("silence" as const);

  const chunks = await deps.indexing.indexThread(
    item.roomId,
    item.rootMessageId,
    item.messageIds
  );

  if (!(deps.extraction && deps.entities)) {
    return { bufferAgeMs, chunkCount: chunks.length, closureReason };
  }

  const room = await deps.resolveRoom(item.roomId);
  if (!room || room.config.shadowMode || room.config.requireConfirmation) {
    return { bufferAgeMs, chunkCount: chunks.length, closureReason };
  }

  if (!transcript) {
    return { bufferAgeMs, chunkCount: chunks.length, closureReason };
  }

  const existing = await deps.entities.listActive(room.id);
  const drafts = await deps.extraction.extract(
    transcript,
    room,
    existing,
    item.messageIds
  );

  if (drafts.length > 0) {
    await deps.entities.reconcile(room.id, drafts);
  }

  return { bufferAgeMs, chunkCount: chunks.length, closureReason };
}
