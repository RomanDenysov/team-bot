import type { StoredMessage } from "@repo/core/domain/types";
import { disentangleTier1 } from "@repo/core/flow/disentangle";
import type { BufferPort, BufferWorkItem } from "@repo/core/ports/buffer";
import type { Redis } from "@upstash/redis";

const KEY_VERSION = "v1";
const DUE_KEY = `buffer:${KEY_VERSION}:due`;
const WORK_PREFIX = `buffer:${KEY_VERSION}:work:`;
const ROOM_PREFIX = `buffer:${KEY_VERSION}:room:`;
const DEFAULT_SILENCE_MS = 5 * 60 * 1000;
const DEFAULT_MAX_CHARS = 8000;
const DEFAULT_LEASE_MS = 60_000;
const DEFAULT_RETRY_MS = 30_000;

export interface RedisBufferConfig {
  leaseMs?: number;
  maxChars?: number;
  redis: Redis;
  retryAfterMs?: number;
  silenceMs?: number;
}

function workKey(workId: string): string {
  return `${WORK_PREFIX}${workId}`;
}

function bufferDeadline(
  lastActivityMs: number,
  silenceMs: number,
  now: number,
  maxChars: number,
  textLength: number
): number {
  const score = textLength >= maxChars ? now : lastActivityMs + silenceMs;
  if (!Number.isFinite(score)) {
    throw new Error(`invalid buffer deadline: ${score}`);
  }
  return score;
}

export function createRedisBuffer(config: RedisBufferConfig): BufferPort {
  const silenceMs = config.silenceMs ?? DEFAULT_SILENCE_MS;
  const maxChars = config.maxChars ?? DEFAULT_MAX_CHARS;
  const leaseMs = config.leaseMs ?? DEFAULT_LEASE_MS;
  const retryAfterMs = config.retryAfterMs ?? DEFAULT_RETRY_MS;

  return {
    async scheduleMessage(roomId, message) {
      const roomKey = `${ROOM_PREFIX}${roomId}`;
      const backlog = (
        (await config.redis.get<StoredMessage[]>(roomKey)) ?? []
      ).concat(message);

      await config.redis.set(roomKey, backlog, { ex: 60 * 60 * 24 });

      const threads = disentangleTier1(
        backlog.map((item) => ({
          id: item.id,
          participantId: item.participantId,
          text: item.text,
          timestamp: item.timestamp,
          replyToMessageId: item.replyToMessageId,
          mentionsParticipantIds: item.mentionsParticipantIds,
        }))
      );

      const now = Date.now();

      for (const thread of threads) {
        const threadMessages = backlog.filter((item) =>
          thread.messageIds.includes(item.id)
        );
        const text = threadMessages.map((item) => item.text).join("\n");
        const lastActivity = Math.max(
          ...threadMessages.map((item) => item.timestamp)
        );
        const dueAt = bufferDeadline(
          lastActivity,
          silenceMs,
          now,
          maxChars,
          text.length
        );
        const workId = `${roomId}:${thread.rootMessageId}`;

        const item: BufferWorkItem = {
          workId,
          roomId,
          rootMessageId: thread.rootMessageId,
          messageIds: thread.messageIds,
          leaseToken: crypto.randomUUID(),
        };

        await config.redis.set(workKey(workId), item, { ex: 60 * 60 * 24 });
        await config.redis.zadd(DUE_KEY, { score: dueAt, member: workId });
      }
    },

    async claimDueWork(limit = 5) {
      const now = Date.now();
      const dueIds = (await config.redis.zrange(DUE_KEY, 0, now, {
        byScore: true,
        offset: 0,
        count: limit,
      })) as string[];

      const claimed: BufferWorkItem[] = [];

      for (const workId of dueIds) {
        const removed = await config.redis.zrem(DUE_KEY, workId);
        if (removed === 0) {
          continue;
        }

        const raw = await config.redis.get<BufferWorkItem>(workKey(workId));
        if (!raw) {
          continue;
        }

        const leased: BufferWorkItem = {
          ...raw,
          leaseToken: crypto.randomUUID(),
        };

        await config.redis.set(workKey(workId), leased, {
          ex: Math.ceil(leaseMs / 1000),
        });
        claimed.push(leased);
      }

      return claimed;
    },

    async acknowledge(workId, leaseToken) {
      const raw = await config.redis.get<BufferWorkItem>(workKey(workId));
      if (!raw || raw.leaseToken !== leaseToken) {
        throw new Error(`Invalid lease for ${workId}`);
      }

      const roomKey = `${ROOM_PREFIX}${raw.roomId}`;
      const backlog =
        (await config.redis.get<StoredMessage[]>(roomKey)) ?? [];
      const processed = new Set(raw.messageIds);
      const remaining = backlog.filter((item) => !processed.has(item.id));

      if (remaining.length === 0) {
        await config.redis.del(roomKey);
      } else {
        await config.redis.set(roomKey, remaining, { ex: 60 * 60 * 24 });
      }

      await config.redis.del(workKey(workId));
    },

    async claimRoomWork(roomId) {
      const prefix = `${WORK_PREFIX}${roomId}:`;
      const keys = (await config.redis.keys(`${WORK_PREFIX}*`)) as string[];
      const claimed: BufferWorkItem[] = [];

      for (const key of keys) {
        if (!key.startsWith(prefix)) {
          continue;
        }

        const workId = key.slice(WORK_PREFIX.length);
        await config.redis.zrem(DUE_KEY, workId);

        const raw = await config.redis.get<BufferWorkItem>(workKey(workId));
        if (!raw) {
          continue;
        }

        const leased: BufferWorkItem = {
          ...raw,
          leaseToken: crypto.randomUUID(),
        };

        await config.redis.set(workKey(workId), leased, {
          ex: Math.ceil(leaseMs / 1000),
        });
        claimed.push(leased);
      }

      return claimed;
    },

    async release(workId, leaseToken, retryAfter = retryAfterMs) {
      const raw = await config.redis.get<BufferWorkItem>(workKey(workId));
      if (!raw || raw.leaseToken !== leaseToken) {
        throw new Error(`Invalid lease for ${workId}`);
      }

      const dueAt = Date.now() + retryAfter;
      await config.redis.zadd(DUE_KEY, { score: dueAt, member: workId });
    },

    async broom(limit = 20) {
      const keys = (await config.redis.keys(`${WORK_PREFIX}*`)) as string[];
      let requeued = 0;

      for (const key of keys.slice(0, limit)) {
        const workId = key.slice(WORK_PREFIX.length);
        const score = await config.redis.zscore(DUE_KEY, workId);
        if (score !== null) {
          continue;
        }

        const dueAt = Date.now() + retryAfterMs;
        await config.redis.zadd(DUE_KEY, { score: dueAt, member: workId });
        requeued += 1;
      }

      return requeued;
    },
  };
}
