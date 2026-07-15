import { describe, expect, test } from "bun:test";
import { DEFAULT_ROOM_CONFIG, type Room } from "@repo/core/domain/types";
import type { StorePort } from "../ports";
import {
  applyExtractionDrafts,
  type ApplyExtractionDeps,
} from "./apply-extraction";

const ROOM: Room = {
  id: "room-1",
  organizationId: "acct",
  botId: "00000000-0000-4000-8000-000000000001",
  chatTitle: null,
  enabled: true,
  externalThreadId: "chat-1",
  source: "telegram",
  mode: "ambient",
  config: DEFAULT_ROOM_CONFIG,
};

function createStore(markNoise: StorePort["markNoise"]): StorePort {
  return {
    async createRoom() {
      return ROOM;
    },
    async resolveRoom() {
      return ROOM;
    },
    async saveMessage() {
      throw new Error("not implemented");
    },
    markNoise,
    async seenBefore() {
      return false;
    },
    async resolveParticipant() {
      return null;
    },
    async upsertParticipant() {
      throw new Error("not implemented");
    },
    async resolveMessageByExternalId() {
      return null;
    },
  };
}

function createDeps(overrides: Partial<ApplyExtractionDeps> = {}): ApplyExtractionDeps {
  return {
    entities: {
      async listActive() {
        return [];
      },
      async reconcile() {
        return [];
      },
    },
    progress: {
      async emit() {},
    },
    store: createStore(async () => {}),
    ...overrides,
  };
}

describe("applyExtractionDrafts", () => {
  test("reconciles drafts and marks untouched messages as noise", async () => {
    const marked: string[] = [];
    let reconciled = false;

    const result = await applyExtractionDrafts(
      createDeps({
        entities: {
          async listActive() {
            return [];
          },
          async reconcile() {
            reconciled = true;
            return [];
          },
        },
        store: createStore(async (messageId) => {
          marked.push(messageId);
        }),
      }),
      {
        room: ROOM,
        drafts: [
          {
            op: "create",
            entityType: "shopping-item",
            entityId: null,
            data: { item: "milk" },
            sourceMessageIds: ["msg-1"],
          },
        ],
        sourceMessageIds: ["msg-1", "msg-2"],
      }
    );

    expect(result.outcome).toBe("applied");
    expect(reconciled).toBe(true);
    expect(marked).toEqual(["msg-2"]);
  });

  test("marks all source messages noise when extraction is empty", async () => {
    const marked: string[] = [];

    const result = await applyExtractionDrafts(
      createDeps({
        store: createStore(async (messageId) => {
          marked.push(messageId);
        }),
      }),
      {
        room: ROOM,
        drafts: [],
        sourceMessageIds: ["msg-1", "msg-2"],
      }
    );

    expect(result.outcome).toBe("empty");
    expect(marked).toEqual(["msg-1", "msg-2"]);
  });
});
