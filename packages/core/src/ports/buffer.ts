import type { StoredMessage } from "../domain/types";

export interface BufferPort {
  /** Mark work complete and remove from due queue. */
  acknowledge(workId: string, leaseToken: string): Promise<void>;
  /** Re-enqueue orphaned work items whose leases expired. */
  broom?(limit?: number): Promise<number>;
  /** Claim all pending thread windows for a room, ignoring silence debounce. */
  claimRoomWork?(roomId: string): Promise<BufferWorkItem[]>;
  /** Claim due thread windows ready for compaction. Returns lease tokens. */
  claimDueWork(limit?: number): Promise<BufferWorkItem[]>;
  /** Release a failed claim for retry with backoff. */
  release(
    workId: string,
    leaseToken: string,
    retryAfterMs?: number
  ): Promise<void>;
  /** Track a persisted message for debounced compaction. */
  scheduleMessage(roomId: string, message: StoredMessage): Promise<void>;
}

export interface BufferWorkItem {
  leaseToken: string;
  messageIds: string[];
  roomId: string;
  rootMessageId: string;
  workId: string;
}
