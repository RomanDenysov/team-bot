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
import { BGE_M3_MODEL } from "@repo/embeddings";
import { Redis } from "@upstash/redis";
import { asc, eq } from "drizzle-orm";
import { createOpenRouterAdapter } from "./adapters/openrouter";
import { createProgressPort } from "./adapters/progress";
import { createRedisBuffer } from "./adapters/redis-buffer";
import { createRulesRouter } from "./adapters/rules-router";
import { createDynamicTelegramChatPort } from "./adapters/telegram-chat";
import { createBotTokenCrypto } from "./bots/resolve";
import { getEmbedding, getModelCacheDir } from "./embedding";
import { createExtractorPort } from "./entities/extractor";
import { renderRoomConfirmation, renderRoomLists } from "./entities/registry";
import { env } from "./env";
import { runCompactionForRoom } from "./workers/compaction";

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

  const openRouterApiKey = env.OPENROUTER_API_KEY;
  const llmConfigured = Boolean(openRouterApiKey);
  const llm: LLMPort = openRouterApiKey
    ? createOpenRouterAdapter({
        apiKey: openRouterApiKey,
        appName: "team-bot-v1",
      })
    : requireProductionAdapter(createStubLlm(), "OPENROUTER_API_KEY");

  logAiSubsystemStatus(llmConfigured);

  const progress = createProgressPort({ db });
  const router = createRulesRouter();
  const buffer = createBuffer();

  const chat: ChatPort = createDynamicTelegramChatPort({
    db,
    decrypt: createBotTokenCrypto().decrypt,
    resolveChatId: async (roomId) => roomChatMap.get(roomId) ?? null,
  });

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
    flushRoomBuffer: buffer?.claimRoomWork
      ? async (roomId) => {
          await runCompactionForRoom(
            {
              buffer,
              db,
              indexing,
              extraction,
              entities,
              progress,
              store,
              resolveRoom: async (id) => resolveRoomById(db, id),
            },
            roomId
          );
        }
      : undefined,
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
    organizationId: row.organizationId,
    botId: row.botId,
    chatTitle: row.chatTitle,
    enabled: row.enabled,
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
    complete(input) {
      console.warn("[llm] stub completion — OPENROUTER_API_KEY not set", {
        model: input.model,
        messageCount: input.messages.length,
      });
      return Promise.resolve({ text: "LLM is not configured." });
    },
  };
}

function logAiSubsystemStatus(llmConfigured: boolean): void {
  console.info("[ai] subsystem configured", {
    embedding: {
      model: BGE_M3_MODEL,
      cacheDir: getModelCacheDir(),
    },
    llm: llmConfigured
      ? { provider: "openrouter", model: env.OPENROUTER_MODEL }
      : { provider: "stub", model: env.OPENROUTER_MODEL },
    extraction: llmConfigured ? "enabled" : "stub",
  });
}
