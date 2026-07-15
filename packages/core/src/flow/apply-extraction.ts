import type { Room } from "../domain/types";
import type { EntityPort, ProgressPort, StorePort } from "../ports";
import type { EntityDraft } from "./extraction";

export type ApplyExtractionOutcome =
  | "empty"
  | "pending_confirmation"
  | "shadow"
  | "applied";

export interface ApplyExtractionInput {
  confirmed?: boolean;
  drafts: EntityDraft[];
  room: Room;
  sourceMessageIds: string[];
}

export interface ApplyExtractionDeps {
  entities: EntityPort;
  progress: ProgressPort;
  renderConfirmation?: (room: Room, drafts: EntityDraft[]) => string;
  store: StorePort;
}

export interface ApplyExtractionResult {
  appliedCount: number;
  confirmationText?: string;
  outcome: ApplyExtractionOutcome;
}

export async function applyExtractionDrafts(
  deps: ApplyExtractionDeps,
  input: ApplyExtractionInput
): Promise<ApplyExtractionResult> {
  const { room, drafts, confirmed = false, sourceMessageIds } = input;

  if (drafts.length === 0) {
    await markUntouchedAsNoise(deps.store, sourceMessageIds, drafts);
    return { outcome: "empty", appliedCount: 0 };
  }

  if (room.config.requireConfirmation && !confirmed) {
    const confirmationText = deps.renderConfirmation
      ? deps.renderConfirmation(room, drafts)
      : `Found ${drafts.length} proposed change(s). Reply /confirm to apply.`;

    return {
      outcome: "pending_confirmation",
      appliedCount: 0,
      confirmationText,
    };
  }

  if (room.config.shadowMode) {
    await deps.progress.emit(room.id, "shadow_extract", {
      draftCount: drafts.length,
      shadow: true,
      drafts: drafts.map((draft) => ({
        op: draft.op,
        entityType: draft.entityType,
        data: draft.data,
      })),
    });
    await markUntouchedAsNoise(deps.store, sourceMessageIds, drafts);
    return { outcome: "shadow", appliedCount: 0 };
  }

  const refs = await deps.entities.reconcile(room.id, drafts);
  await deps.progress.emit(room.id, "reconcile", refs);
  await markUntouchedAsNoise(deps.store, sourceMessageIds, drafts);

  return { outcome: "applied", appliedCount: refs.length };
}

async function markUntouchedAsNoise(
  store: StorePort,
  messageIds: string[],
  drafts: EntityDraft[]
): Promise<void> {
  const touched = new Set(drafts.flatMap((draft) => draft.sourceMessageIds));

  for (const messageId of messageIds) {
    if (!touched.has(messageId)) {
      await store.markNoise(messageId);
    }
  }
}
