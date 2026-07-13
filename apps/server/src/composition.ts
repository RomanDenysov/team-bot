import type { Room } from "@repo/core/domain/types";
import { normalizeRoomConfig } from "@repo/core/domain/types";
import type { Deps } from "@repo/core/flow/pipeline";
import type { ChatPort, LLMPort } from "@repo/core/ports";
import {
  createDb,
  createEntityStore,
  createIndexing,
  createRetrieval,
  createStore,
  type Database,
} from "@repo/db";
import { toStoredMessage } from "@repo/db/message-mapper";
import { messages } from "@repo/db/schema";
import { Redis } from "@upstash/redis";
import { asc, eq } from "drizzle-orm";
import { createOpenRouterAdapter } from "./adapters/openrouter";
import { createProgressPort } from "./adapters/progress";
import { createRedisBuffer } from "./adapters/redis-buffer";
import { createRulesRouter } from "./adapters/rules-router";
import { createTelegramChatPort } from "./adapters/telegram";
import { getEmbedding } from "./embedding";
import { createExtractorPort } from "./entities/extractor";
import { renderRoomConfirmation, renderRoomLists } from "./entities/registry";
import { env } from "./env";

export interface AppContext {
  db: Database | null;
  deps: Deps | null;
  roomCache: Map<string, Room>;
  roomChatMap: Map<string, string>;
}

const roomChatMap = new Map<string, string>();
const roomCache = new Map<string, Room>();

function createBuffer() {
  if (!(env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN)) {
    return;
  }

  const redis = new Redis({
    url: env.UPSTASH_REDIS_REST_URL,
    token: env.UPSTASH_REDIS_REST_TOKEN,
  });

  return createRedisBuffer({
    redis,
    silenceMs: env.BUFFER_SILENCE_MS,
    maxChars: env.BUFFER_MAX_CHARS,
    leaseMs: env.BUFFER_LEASE_MS,
    retryAfterMs: env.BUFFER_RETRY_MS,
  });
}

function requireProductionAdapter<T>(fallback: T, name: string): T {
  if (env.NODE_ENV === "production") {
    throw new Error(`${name} is required in production`);
  }

  return fallback;
}

export function createAppContext(): AppContext {
  if (!env.DATABASE_URL) {
    if (env.NODE_ENV === "production") {
      throw new Error("DATABASE_URL is required in production");
    }
    return { db: null, deps: null, roomChatMap, roomCache };
  }

  const db = createDb(env.DATABASE_URL);
  const store = createStore(db);
  const embedding = getEmbedding();
  const indexing = createIndexing(db, embedding);
  const retrieval = createRetrieval(db);
  const entities = createEntityStore(db);

  const llm: LLMPort = env.OPENROUTER_API_KEY
    ? createOpenRouterAdapter({
        apiKey: env.OPENROUTER_API_KEY,
        appName: "team-bot-v1",
      })
    : requireProductionAdapter(createStubLlm(), "OPENROUTER_API_KEY");

  const progress = createProgressPort({ db });
  const router = createRulesRouter();
  const buffer = createBuffer();

  const chat: ChatPort = env.TELEGRAM_BOT_TOKEN
    ? createTelegramChatPort({
        botToken: env.TELEGRAM_BOT_TOKEN,
        resolveChatId: async (roomId) => roomChatMap.get(roomId) ?? null,
      })
    : requireProductionAdapter(createStubChat(), "TELEGRAM_BOT_TOKEN");

  const extraction = createExtractorPort({
    llm,
    model: env.OPENROUTER_MODEL,
    db,
    progress,
  });

  const deps: Deps = {
    buffer,
    chat,
    embedding,
    entities,
    extraction,
    indexing,
    llm,
    progress,
    reasoningModel: env.OPENROUTER_MODEL,
    retrieval,
    router,
    store,
    renderList: (room, entityRefs) => renderRoomLists(entityRefs, room),
    renderConfirmation: (room, drafts) => renderRoomConfirmation(room, drafts),
    loadTranscript: async (roomId) => loadRoomTranscript(db, roomId),
  };

  return { db, deps, roomChatMap, roomCache };
}

export async function loadRoomTranscript(
  db: Database,
  roomId: string,
  limit = 50
): Promise<{ transcript: string; messageIds: string[] }> {
  const rows = await db
    .select()
    .from(messages)
    .where(eq(messages.roomId, roomId))
    .orderBy(asc(messages.timestamp))
    .limit(limit);

  const stored = rows.map(toStoredMessage);

  return {
    transcript: stored.map((message) => message.text).join("\n"),
    messageIds: stored.map((message) => message.id),
  };
}

export async function resolveRoomById(
  db: Database,
  roomId: string
): Promise<Room | null> {
  const cached = roomCache.get(roomId);
  if (cached) {
    return cached;
  }

  const row = await db.query.rooms.findFirst({
    where: (table, { eq: eqOp }) => eqOp(table.id, roomId),
  });

  if (!row) {
    return null;
  }

  const room: Room = {
    id: row.id,
    accountId: row.accountId,
    externalThreadId: row.externalThreadId,
    source: row.source,
    mode: row.mode,
    config: normalizeRoomConfig(row.config),
  };
  roomCache.set(room.id, room);
  return room;
}

function createStubLlm(): LLMPort {
  return {
    complete() {
      return Promise.resolve({ text: "LLM is not configured." });
    },
  };
}

function createStubChat(): ChatPort {
  return {
    send(roomId, text) {
      console.info(`[chat stub] ${roomId}: ${text}`);
      return Promise.resolve();
    },
  };
}
