import { describe, expect, test } from "bun:test";
import type { StoredMessage } from "@repo/core/domain/types";
import { createRedisBuffer } from "../adapters/redis-buffer";

function createMessage(id: string, text: string): StoredMessage {
  return {
    id,
    roomId: "room-1",
    participantId: "participant-1",
    externalMessageId: `ext-${id}`,
    text,
    timestamp: new Date("2026-01-01T12:00:00Z"),
    mentionsBot: false,
    isReplyToBot: false,
    mentionsParticipantIds: [],
    replyToMessageId: null,
    indexedAt: null,
    isNoise: false,
  };
}

describe("createRedisBuffer", () => {
  test("claims, acknowledges with lease token, and rejects invalid ack", async () => {
    const store = new Map<string, unknown>();
    const zsets = new Map<string, Map<string, number>>();

    const redis = {
      async get<T>(key: string) {
        return (store.get(key) as T | undefined) ?? null;
      },
      async set(key: string, value: unknown) {
        store.set(key, value);
      },
      async del(key: string) {
        store.delete(key);
      },
      async zadd(key: string, item: { score: number; member: string }) {
        const bucket = zsets.get(key) ?? new Map<string, number>();
        bucket.set(item.member, item.score);
        zsets.set(key, bucket);
      },
      async zrem(key: string, member: string) {
        const bucket = zsets.get(key);
        if (!bucket?.has(member)) {
          return 0;
        }
        bucket.delete(member);
        return 1;
      },
      async zrange(key: string, _min: number, max: number) {
        const bucket = zsets.get(key);
        if (!bucket) {
          return [];
        }
        return [...bucket.entries()]
          .filter(([, score]) => score <= max)
          .map(([member]) => member);
      },
      async zscore(key: string, member: string) {
        return zsets.get(key)?.get(member) ?? null;
      },
      async keys(pattern: string) {
        const prefix = pattern.replace("*", "");
        return [...store.keys()].filter((key) => key.startsWith(prefix));
      },
    };

    const buffer = createRedisBuffer({
      redis: redis as never,
      silenceMs: 0,
      maxChars: 10_000,
      leaseMs: 60_000,
      retryAfterMs: 1,
    });

    await buffer.scheduleMessage("room-1", createMessage("m1", "hello"));

    const claimed = await buffer.claimDueWork(5);
    expect(claimed).toHaveLength(1);

    const work = claimed[0];
    if (!work) {
      throw new Error("expected claimed work");
    }

    await buffer.acknowledge(work.workId, work.leaseToken);

    await expect(
      buffer.acknowledge(work.workId, "wrong-token")
    ).rejects.toThrow("Invalid lease");
  });
});
