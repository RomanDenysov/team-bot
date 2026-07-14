import { describe, expect, mock, test } from "bun:test";
import { normalizeRoomConfig, type Room } from "@repo/core/domain/types";
import type { BufferWorkItem } from "@repo/core/ports/buffer";

mock.module("@repo/db", () => ({
  loadMessagesByIds: async () => [
    {
      id: "msg-1",
      roomId: "room-compact",
      participantId: "participant-1",
      externalMessageId: "ext-1",
      text: "hello thread",
      timestamp: new Date("2026-01-01T12:00:00Z"),
      mentionsBot: false,
      isReplyToBot: false,
      mentionsParticipantIds: [],
      replyToMessageId: null,
      indexedAt: null,
      isNoise: false,
    },
  ],
}));

import { runCompactionBatch } from "./compaction";

describe("runCompactionBatch", () => {
  const room: Room = {
    id: "room-compact",
    organizationId: "default",
    botId: "00000000-0000-4000-8000-000000000002",
    chatTitle: null,
    enabled: true,
    externalThreadId: "123",
    source: "telegram",
    mode: "ambient",
    config: normalizeRoomConfig({ entitySchemas: ["shopping-list@1"] }),
  };

  test("acknowledges claimed work after indexing", async () => {
    const workItem: BufferWorkItem = {
      workId: "work-1",
      leaseToken: "lease-1",
      roomId: room.id,
      rootMessageId: "root-1",
      messageIds: ["msg-1"],
    };

    let acknowledged = false;
    let broomCalled = false;

    const processed = await runCompactionBatch(
      {
        buffer: {
          async scheduleMessage() {},
          async claimDueWork() {
            return [workItem];
          },
          async acknowledge(workId, leaseToken) {
            expect(workId).toBe("work-1");
            expect(leaseToken).toBe("lease-1");
            acknowledged = true;
          },
          async release() {
            throw new Error("should not release");
          },
          async broom() {
            broomCalled = true;
            return 0;
          },
        },
        db: {} as never,
        indexing: {
          async indexMessage() {
            return [];
          },
          async indexThread() {
            return [
              {
                id: "chunk-1",
                roomId: room.id,
                conversationThreadId: "thread-1",
                messageIds: ["msg-1"],
                text: "hello",
                chunkIndex: 0,
              },
            ];
          },
        },
        resolveRoom: async () => room,
        store: {} as never,
      },
      1
    );

    expect(processed).toBe(1);
    expect(acknowledged).toBe(true);
    expect(broomCalled).toBe(true);
  });

  test("releases work when compaction fails", async () => {
    const workItem: BufferWorkItem = {
      workId: "work-2",
      leaseToken: "lease-2",
      roomId: room.id,
      rootMessageId: "root-2",
      messageIds: ["msg-2"],
    };

    let released = false;

    const processed = await runCompactionBatch({
      buffer: {
        async scheduleMessage() {},
        async claimDueWork() {
          return [workItem];
        },
        async acknowledge() {
          throw new Error("should not acknowledge");
        },
        async release(workId, leaseToken) {
          expect(workId).toBe("work-2");
          expect(leaseToken).toBe("lease-2");
          released = true;
        },
      },
      db: {} as never,
      indexing: {
        async indexMessage() {
          return [];
        },
        async indexThread() {
          throw new Error("index failed");
        },
      },
      resolveRoom: async () => room,
      store: {} as never,
    });

    expect(processed).toBe(0);
    expect(released).toBe(true);
  });
});
