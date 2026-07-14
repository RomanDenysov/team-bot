import { describe, expect, test } from "bun:test";
import type { StoredMessage } from "@repo/core/domain/types";
import { createRedisBuffer } from "../adapters/redis-buffer";

function createMessage(
  id: string,
  text: string,
  timestamp = new Date("2026-01-01T12:00:00Z")
): StoredMessage {
  return {
    id,
    roomId: "room-1",
    participantId: "participant-1",
    externalMessageId: `ext-${id}`,
    text,
    timestamp,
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

  test("stores timestamps as epoch ms and revives Date on read", async () => {
    const store = new Map<string, unknown>();
    const zsets = new Map<string, Map<string, number>>();

    const redis = {
      async get<T>(key: string) {
        return (store.get(key) as T | undefined) ?? null;
      },
      async set(key: string, value: unknown) {
        store.set(key, value);
      },
      async del(_key: string) {},
      async zadd(key: string, item: { score: number; member: string }) {
        const bucket = zsets.get(key) ?? new Map<string, number>();
        bucket.set(item.member, item.score);
        zsets.set(key, bucket);
      },
      async zrem() {
        return 1;
      },
      async zrange() {
        return [];
      },
      async zscore() {
        return null;
      },
      async keys() {
        return [];
      },
    };

    const buffer = createRedisBuffer({
      redis: redis as never,
      silenceMs: 60_000,
      maxChars: 10_000,
      leaseMs: 60_000,
      retryAfterMs: 1,
    });

    const timestamp = new Date("2026-07-14T20:36:56.000Z");
    const indexedAt = new Date("2026-07-14T20:37:00.000Z");
    const message = {
      ...createMessage("m1", "hello"),
      timestamp,
      indexedAt,
    };

    await buffer.scheduleMessage("room-1", message);

    const roomKey = [...store.keys()].find((key) => key.includes("room:"));
    if (!roomKey) {
      throw new Error("expected room backlog key");
    }

    const raw = store.get(roomKey) as Record<string, unknown>[];
    expect(raw).toHaveLength(1);
    const stored = raw[0];
    if (!stored) {
      throw new Error("expected stored message");
    }

    expect(stored.timestampMs).toBe(timestamp.getTime());
    expect(stored.indexedAtMs).toBe(indexedAt.getTime());
    expect(stored).not.toHaveProperty("timestamp");
    expect(stored).not.toHaveProperty("indexedAt");

    await expect(
      buffer.scheduleMessage(
        "room-1",
        createMessage("m2", "world", new Date("2026-07-14T20:37:10.000Z"))
      )
    ).resolves.toBeUndefined();

    const backlog = store.get(roomKey) as {
      timestampMs: number;
      indexedAtMs: number | null;
    }[];
    expect(backlog).toHaveLength(2);
    expect(typeof backlog[0]?.timestampMs).toBe("number");
    expect(typeof backlog[1]?.timestampMs).toBe("number");
  });
});
