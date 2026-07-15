import type { Room } from "@repo/core/domain/types";
import { applyExtractionDrafts } from "@repo/core/flow/apply-extraction";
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
  return processCompactionWorkItems(deps, workItems);
}

export async function runCompactionForRoom(
  deps: CompactionDeps,
  roomId: string
): Promise<number> {
  if (!deps.buffer.claimRoomWork) {
    return 0;
  }

  const workItems = await deps.buffer.claimRoomWork(roomId);
  return processCompactionWorkItems(deps, workItems);
}

async function processCompactionWorkItems(
  deps: CompactionDeps,
  workItems: BufferWorkItem[]
): Promise<number> {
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
        draftCount: result.draftCount,
        extractionOutcome: result.extractionOutcome,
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

export function startCompactionWorker(
  deps: CompactionDeps,
  intervalMs = 10_000
): void {
  async function tick() {
    try {
      const processed = await runCompactionBatch(deps);
      if (processed > 0) {
        console.info("[compaction] processed work items", { processed });
      }
    } catch (error) {
      console.warn("[compaction] background tick failed", error);
    }
  }

  tick().catch((error) => {
    console.warn("[compaction] initial tick failed", error);
  });
  setInterval(() => {
    tick().catch((error) => {
      console.warn("[compaction] background tick failed", error);
    });
  }, intervalMs);
  console.info("[compaction] background worker started", { intervalMs });
}

async function compactWorkItem(
  deps: CompactionDeps,
  item: BufferWorkItem
): Promise<{
  bufferAgeMs: number;
  chunkCount: number;
  closureReason: "silence" | "size" | "manual";
  draftCount: number;
  extractionOutcome: string | null;
}> {
  const messages = await loadMessagesByIds(deps.db, item.messageIds);
  const transcript = buildThreadText(messages);
  const bufferAgeMs =
    messages.length > 0
      ? Date.now() - Math.min(...messages.map((message) => message.timestamp))
      : 0;
  const closureReason =
    transcript.length >= 8000 ? ("size" as const) : ("silence" as const);

  const chunks = await deps.indexing.indexThread(
    item.roomId,
    item.rootMessageId,
    item.messageIds
  );

  let draftCount = 0;
  let extractionOutcome: string | null = null;

  if (deps.extraction && deps.entities && deps.progress) {
    const room = await deps.resolveRoom(item.roomId);
    if (room && transcript) {
      const existing = await deps.entities.listActive(room.id);
      const drafts = await deps.extraction.extract(
        transcript,
        room,
        existing,
        item.messageIds
      );
      draftCount = drafts.length;

      const result = await applyExtractionDrafts(
        {
          entities: deps.entities,
          progress: deps.progress,
          store: deps.store,
        },
        {
          room,
          drafts,
          sourceMessageIds: item.messageIds,
        }
      );
      extractionOutcome = result.outcome;
    }
  }

  return {
    bufferAgeMs,
    chunkCount: chunks.length,
    closureReason,
    draftCount,
    extractionOutcome,
  };
}
