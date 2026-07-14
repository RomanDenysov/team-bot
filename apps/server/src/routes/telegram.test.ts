import { afterAll, describe, expect, test } from "bun:test";
import {
  DEFAULT_ROOM_CONFIG,
  normalizeRoomConfig,
  type Room,
} from "@repo/core/domain/types";
import type { Deps } from "@repo/core/flow/pipeline";
import type { Database } from "@repo/db";
import { Hono } from "hono";
import type { ResolvedTelegramBot } from "../bots/resolve";
import { createTelegramRoutes } from "../routes/telegram";
import { processTelegramWebhook } from "../routes/telegram-handler";

const TEST_BOT_ID = "00000000-0000-4000-8000-000000000010";
const TEST_BOT: ResolvedTelegramBot = {
  id: TEST_BOT_ID,
  organizationId: "default",
  token: "test-token",
  webhookSecret: "expected-secret",
  botUserId: 999,
  botUsername: "bot",
};

const TEST_ROOM: Room = {
  id: "room-created",
  organizationId: "default",
  botId: TEST_BOT_ID,
  chatTitle: null,
  enabled: true,
  externalThreadId: "-1001",
  source: "telegram",
  mode: "ambient",
  config: DEFAULT_ROOM_CONFIG,
};

function createWebhookDeps(
  overrides: Omit<Partial<Deps>, "store"> & {
    store?: Partial<Deps["store"]>;
  } = {}
): Deps {
  const baseStore: Deps["store"] = {
    async seenBefore() {
      return false;
    },
    async saveMessage(msg) {
      return {
        id: "msg-1",
        roomId: msg.roomId,
        participantId: msg.participantId,
        externalMessageId: msg.externalMessageId,
        text: msg.text,
        timestamp: msg.timestamp,
        mentionsBot: msg.mentionsBot,
        isReplyToBot: msg.isReplyToBot,
        mentionsParticipantIds: msg.mentionsParticipantIds,
        replyToMessageId: msg.replyToMessageId,
        indexedAt: null,
        isNoise: false,
      };
    },
    async markNoise() {},
    async resolveMessageByExternalId() {
      return null;
    },
    async resolveParticipant() {
      return null;
    },
    async resolveRoom() {
      return TEST_ROOM;
    },
    async createRoom(input) {
      return {
        id: TEST_ROOM.id,
        organizationId: input.organizationId,
        botId: input.botId,
        chatTitle: input.chatTitle ?? null,
        enabled: input.enabled,
        externalThreadId: input.externalThreadId,
        source: input.source,
        mode: input.mode,
        config: normalizeRoomConfig(input.config),
      };
    },
    async upsertParticipant(_roomId, externalUserId, displayName) {
      return {
        id: "participant-1",
        roomId: _roomId,
        externalUserId,
        displayName,
      };
    },
  };

  return {
    chat: {
      async send() {},
      ...overrides.chat,
    },
    embedding: {
      dimensions: 1024,
      async embed(texts) {
        return texts.map(() => Array.from({ length: 1024 }, () => 0.1));
      },
      ...overrides.embedding,
    },
    entities: {
      async listActive() {
        return [];
      },
      async reconcile() {
        return [];
      },
      ...overrides.entities,
    },
    indexing: {
      async indexMessage() {
        return [];
      },
      async indexThread() {
        return [];
      },
      ...overrides.indexing,
    },
    llm: {
      async complete() {
        return { text: "assistant reply" };
      },
      ...overrides.llm,
    },
    progress: {
      async emit() {},
      ...overrides.progress,
    },
    reasoningModel: "test-model",
    retrieval: {
      async retrieve() {
        return { chunks: [], entities: [], recentMessages: [] };
      },
      ...overrides.retrieval,
    },
    router: {
      async classify(msg) {
        if (msg.text.startsWith("/list")) {
          return { action: "command", command: "list", reason: "command" };
        }
        if (msg.mentionsBot || msg.isReplyToBot) {
          return { action: "engage", reason: "direct_mention" };
        }
        return { action: "ignore", reason: "question" };
      },
      ...overrides.router,
    },
    store: {
      ...baseStore,
      ...overrides.store,
    },
    buffer: overrides.buffer,
    extraction: overrides.extraction,
    loadTranscript: overrides.loadTranscript,
    renderList: overrides.renderList,
    renderConfirmation: overrides.renderConfirmation,
  };
}

function createTestApp(deps: Deps | null, db: Database | null = null) {
  const app = new Hono();
  app.route(
    "/",
    createTelegramRoutes({
      db,
      deps,
      roomCache: new Map(),
      roomChatMap: new Map(),
    })
  );
  return app;
}

function mentionUpdate(text: string) {
  return {
    update_id: 10,
    message: {
      message_id: 10,
      date: Math.floor(Date.now() / 1000),
      text,
      chat: { id: -1001, type: "supergroup" },
      from: { id: 42, is_bot: false, first_name: "Alice" },
      entities: [{ type: "mention", offset: 0, length: 4 }],
    },
  };
}

describe("telegram webhook", () => {
  const previousSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const previousBotUser = process.env.TELEGRAM_BOT_USER_ID;
  const previousBotUsername = process.env.TELEGRAM_BOT_USERNAME;
  const previousEncryptionKey = process.env.BOT_TOKEN_ENCRYPTION_KEY;

  afterAll(() => {
    if (previousSecret === undefined) {
      delete process.env.TELEGRAM_WEBHOOK_SECRET;
    } else {
      process.env.TELEGRAM_WEBHOOK_SECRET = previousSecret;
    }

    if (previousBotUser === undefined) {
      delete process.env.TELEGRAM_BOT_USER_ID;
    } else {
      process.env.TELEGRAM_BOT_USER_ID = previousBotUser;
    }

    if (previousBotUsername === undefined) {
      delete process.env.TELEGRAM_BOT_USERNAME;
    } else {
      process.env.TELEGRAM_BOT_USERNAME = previousBotUsername;
    }

    if (previousEncryptionKey === undefined) {
      delete process.env.BOT_TOKEN_ENCRYPTION_KEY;
    } else {
      process.env.BOT_TOKEN_ENCRYPTION_KEY = previousEncryptionKey;
    }
  });

  test("returns 404 for unknown bot", async () => {
    const db = {
      query: {
        bots: {
          findFirst: async () => null,
        },
      },
    } as unknown as Database;

    const app = createTestApp(createWebhookDeps(), db);
    const response = await app.request(`/webhooks/telegram/${TEST_BOT_ID}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ update_id: 1 }),
    });

    expect(response.status).toBe(404);
  });

  test("returns 401 for wrong bot webhook secret", async () => {
    const db = {
      query: {
        bots: {
          findFirst: async () => ({
            id: TEST_BOT_ID,
            organizationId: "default",
            source: "telegram",
            token: "plain:plain:plain",
            externalBotId: "999",
            username: "bot",
            webhookSecret: "expected-secret",
            enabled: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          }),
        },
      },
    } as unknown as Database;

    process.env.BOT_TOKEN_ENCRYPTION_KEY =
      "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

    const app = createTestApp(createWebhookDeps(), db);
    const response = await app.request(`/webhooks/telegram/${TEST_BOT_ID}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Telegram-Bot-Api-Secret-Token": "wrong",
      },
      body: JSON.stringify({ update_id: 1 }),
    });

    expect(response.status).toBe(401);
  });

  test("rejects malformed JSON", async () => {
    const app = createTestApp(createWebhookDeps(), {} as Database);
    const response = await app.request(`/webhooks/telegram/${TEST_BOT_ID}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not-json",
    });

    expect(response.status).toBe(400);
  });

  test("creates disabled rooms for unknown chats", async () => {
    let createdEnabled: boolean | undefined;

    const deps = createWebhookDeps({
      store: {
        async resolveRoom() {
          return null;
        },
        async createRoom(input) {
          createdEnabled = input.enabled;
          return {
            id: "room-new",
            organizationId: input.organizationId,
            botId: input.botId,
            chatTitle: input.chatTitle ?? null,
            enabled: input.enabled,
            externalThreadId: input.externalThreadId,
            source: input.source,
            mode: input.mode,
            config: normalizeRoomConfig(input.config),
          };
        },
      },
    });

    const result = await processTelegramWebhook(
      {
        db: null,
        deps,
        roomCache: new Map(),
        roomChatMap: new Map(),
      },
      TEST_BOT,
      mentionUpdate("@bot hello")
    );

    expect(result).toEqual({ ok: true });
    expect(createdEnabled).toBe(false);
  });

  test("no-ops for disabled rooms without replying", async () => {
    let sent = false;

    const deps = createWebhookDeps({
      store: {
        async resolveRoom() {
          return {
            ...TEST_ROOM,
            enabled: false,
          };
        },
        async saveMessage() {
          throw new Error("should not persist");
        },
      },
      chat: {
        async send() {
          sent = true;
        },
      },
    });

    const result = await processTelegramWebhook(
      {
        db: null,
        deps,
        roomCache: new Map(),
        roomChatMap: new Map(),
      },
      TEST_BOT,
      mentionUpdate("@bot hello")
    );

    expect(result).toEqual({ ok: true });
    expect(sent).toBe(false);
  });

  test("returns duplicate without reprocessing", async () => {
    const deps = createWebhookDeps({
      store: {
        async seenBefore() {
          return true;
        },
        async resolveRoom() {
          return TEST_ROOM;
        },
        async saveMessage() {
          throw new Error("should not save duplicate");
        },
      },
    });

    const result = await processTelegramWebhook(
      {
        db: null,
        deps,
        roomCache: new Map(),
        roomChatMap: new Map(),
      },
      TEST_BOT,
      mentionUpdate("@bot hello")
    );

    expect(result).toEqual({ ok: true, duplicate: true });
  });

  test("processes mention messages", async () => {
    let sent = "";

    const deps = createWebhookDeps({
      chat: {
        async send(_roomId, text) {
          sent = text;
        },
      },
    });

    await processTelegramWebhook(
      {
        db: null,
        deps,
        roomCache: new Map(),
        roomChatMap: new Map(),
      },
      TEST_BOT,
      mentionUpdate("@bot ping")
    );

    expect(sent).toBe("assistant reply");
  });

  test("processes /list command", async () => {
    let sent = "";

    const deps = createWebhookDeps({
      store: {
        async resolveRoom() {
          return {
            id: "room-3",
            organizationId: "default",
            botId: TEST_BOT_ID,
            chatTitle: null,
            enabled: true,
            externalThreadId: "-1003",
            source: "telegram",
            mode: "summoned",
            config: normalizeRoomConfig({
              entitySchemas: ["shopping-list@1"],
            }),
          };
        },
      },
      entities: {
        async listActive() {
          return [
            {
              id: "e1",
              entityType: "shopping-item",
              data: { item: "milk" },
              status: "active",
              dedupeKey: "milk",
              updatedAt: new Date(),
            },
          ];
        },
        async reconcile() {
          return [];
        },
      },
      chat: {
        async send(_roomId, text) {
          sent = text;
        },
      },
    });

    await processTelegramWebhook(
      {
        db: null,
        deps,
        roomCache: new Map(),
        roomChatMap: new Map(),
      },
      TEST_BOT,
      {
        update_id: 11,
        message: {
          message_id: 11,
          date: Math.floor(Date.now() / 1000),
          text: "/list",
          chat: { id: -1003, type: "supergroup" },
          from: { id: 7, is_bot: false, first_name: "Bob" },
          entities: [{ type: "bot_command", offset: 0, length: 5 }],
        },
      }
    );

    expect(sent).toContain("milk");
  });
});
