import { describe, expect, test } from "bun:test";
import type {
  IncomingMessage,
  Room,
  StoredMessage,
} from "@repo/core/domain/types";
import { DEFAULT_ROOM_CONFIG } from "@repo/core/domain/types";
import type { Deps } from "./pipeline";
import { handleMessage } from "./pipeline";

const ROOM: Room = {
  id: "room-1",
  organizationId: "acct",
  botId: "00000000-0000-4000-8000-000000000001",
  enabled: true,
  externalThreadId: "chat-1",
  source: "telegram",
  mode: "summoned",
  config: DEFAULT_ROOM_CONFIG,
};

function incoming(overrides: Partial<IncomingMessage> = {}): IncomingMessage {
  return {
    roomId: ROOM.id,
    participantId: "participant-1",
    externalMessageId: "ext-1",
    text: "hello",
    timestamp: new Date("2026-01-01T12:00:00Z"),
    mentionsBot: false,
    isReplyToBot: false,
    mentionsParticipantIds: [],
    replyToMessageId: null,
    ...overrides,
  };
}

function storedMessage(overrides: Partial<StoredMessage> = {}): StoredMessage {
  return {
    id: "msg-1",
    roomId: ROOM.id,
    participantId: "participant-1",
    externalMessageId: "ext-1",
    text: "hello",
    timestamp: new Date("2026-01-01T12:00:00Z"),
    mentionsBot: false,
    isReplyToBot: false,
    mentionsParticipantIds: [],
    replyToMessageId: null,
    indexedAt: null,
    isNoise: false,
    ...overrides,
  };
}

function createDeps(overrides: Partial<Deps> = {}): {
  deps: Deps;
  progressSteps: string[];
  sent: {
    roomId: string;
    text: string;
    replyToExternalMessageId?: string;
  }[];
} {
  const progressSteps: string[] = [];
  const sent: {
    roomId: string;
    text: string;
    replyToExternalMessageId?: string;
  }[] = [];

  const base = createBaseDeps(progressSteps, sent);
  const deps: Deps = {
    ...base,
    ...overrides,
    store: { ...base.store, ...overrides.store },
    router: overrides.router ?? base.router,
    chat: overrides.chat ?? base.chat,
    llm: overrides.llm ?? base.llm,
    entities: overrides.entities ?? base.entities,
    progress: overrides.progress ?? base.progress,
    indexing: overrides.indexing ?? base.indexing,
    retrieval: overrides.retrieval ?? base.retrieval,
    embedding: overrides.embedding ?? base.embedding,
    buffer: overrides.buffer ?? base.buffer,
  };

  return { deps, progressSteps, sent };
}

function createBaseDeps(
  progressSteps: string[],
  sent: {
    roomId: string;
    text: string;
    replyToExternalMessageId?: string;
  }[]
): Deps {
  return {
    chat: {
      async send(roomId, text, options) {
        sent.push({
          roomId,
          text,
          replyToExternalMessageId: options?.replyToExternalMessageId,
        });
      },
    },
    embedding: {
      dimensions: 1024,
      async embed(texts) {
        return texts.map(() => Array.from({ length: 1024 }, () => 0.1));
      },
    },
    entities: {
      async listActive() {
        return [];
      },
      async reconcile() {
        return [];
      },
    },
    indexing: {
      async indexMessage() {
        return [];
      },
      async indexThread() {
        return [];
      },
    },
    llm: {
      async complete() {
        return { text: "assistant reply" };
      },
    },
    progress: {
      async emit(_roomId, step) {
        progressSteps.push(step);
      },
    },
    reasoningModel: "test-model",
    retrieval: {
      async retrieve() {
        return { chunks: [], entities: [], recentMessages: [] };
      },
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
    },
    store: {
      async seenBefore() {
        return false;
      },
      async saveMessage(msg) {
        return storedMessage({
          id: "msg-1",
          externalMessageId: msg.externalMessageId,
          text: msg.text,
        });
      },
      async markNoise() {},
      async resolveMessageByExternalId() {
        return null;
      },
      async resolveParticipant() {
        return null;
      },
      async resolveRoom() {
        return ROOM;
      },
      async createRoom() {
        return ROOM;
      },
      async upsertParticipant() {
        return {
          id: "participant-1",
          roomId: ROOM.id,
          externalUserId: "user-1",
          displayName: "User",
        };
      },
    },
  };
}

describe("handleMessage", () => {
  test("skips duplicate messages", async () => {
    const { deps, progressSteps, sent } = createDeps({
      store: {
        ...createDeps().deps.store,
        async seenBefore() {
          return true;
        },
      },
    });

    await handleMessage(incoming(), ROOM, deps);

    expect(progressSteps).toEqual(["dedup"]);
    expect(sent).toHaveLength(0);
  });

  test("marks noise and does not index", async () => {
    let marked = false;
    const { deps, progressSteps, sent } = createDeps({
      router: {
        async classify() {
          return { action: "ignore", reason: "noise" };
        },
      },
      store: {
        ...createDeps().deps.store,
        async markNoise() {
          marked = true;
        },
      },
    });

    await handleMessage(incoming(), ROOM, deps);

    expect(marked).toBe(true);
    expect(progressSteps).toContain("mark_noise");
    expect(sent).toHaveLength(0);
  });

  test("ignores unmentioned messages after indexing", async () => {
    const { deps, progressSteps, sent } = createDeps();

    await handleMessage(incoming({ text: "купи багеты" }), ROOM, deps);

    expect(progressSteps).toContain("index");
    expect(progressSteps).toContain("ignored");
    expect(sent).toHaveLength(0);
  });

  test("engages on mention and replies", async () => {
    const { deps, progressSteps, sent } = createDeps();

    await handleMessage(
      incoming({ text: "@bot help", mentionsBot: true }),
      ROOM,
      deps
    );

    expect(progressSteps).toContain("llm");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.text).toBe("assistant reply");
  });

  test("handles /list without LLM", async () => {
    let llmCalled = false;
    const { deps, sent } = createDeps({
      llm: {
        async complete() {
          llmCalled = true;
          return { text: "should not run" };
        },
      },
      entities: {
        async listActive() {
          return [
            {
              id: "e1",
              entityType: "shopping-item",
              data: { item: "baguette", qty: 2 },
              status: "active",
            },
          ];
        },
        async reconcile() {
          return [];
        },
      },
      renderList: () => "list output",
    });

    await handleMessage(incoming({ text: "/list" }), ROOM, deps);

    expect(llmCalled).toBe(false);
    expect(sent[0]?.text).toBe("list output");
  });

  test("schedules buffer instead of indexing when configured", async () => {
    let scheduled = false;
    const { deps, progressSteps } = createDeps({
      buffer: {
        async scheduleMessage() {
          scheduled = true;
        },
        async claimDueWork() {
          return [];
        },
        async acknowledge(_workId, _leaseToken) {},
        async release(_workId, _leaseToken) {},
      },
    });

    await handleMessage(incoming(), ROOM, deps);

    expect(scheduled).toBe(true);
    expect(progressSteps).not.toContain("index");
  });

  test("no-ops for disabled rooms", async () => {
    const { deps, progressSteps } = createDeps();
    const disabledRoom: Room = { ...ROOM, enabled: false };

    await handleMessage(incoming(), disabledRoom, deps);

    expect(progressSteps).toHaveLength(0);
  });

  test("propagates LLM failures", async () => {
    const { deps } = createDeps({
      llm: {
        async complete() {
          throw new Error("llm down");
        },
      },
    });

    await expect(
      handleMessage(
        incoming({ text: "@bot hi", mentionsBot: true }),
        ROOM,
        deps
      )
    ).rejects.toThrow("llm down");
  });

  test("propagates send failures", async () => {
    const { deps } = createDeps({
      chat: {
        async send() {
          throw new Error("send failed");
        },
      },
    });

    await expect(
      handleMessage(
        incoming({ text: "@bot hi", mentionsBot: true }),
        ROOM,
        deps
      )
    ).rejects.toThrow("send failed");
  });
});
