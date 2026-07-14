import { describe, expect, test } from "bun:test";
import { normalizeRoomConfig, type Room } from "@repo/core/domain/types";
import { actionLogs, reviewQueue } from "@repo/db/schema";
import { createExtractorPort } from "../entities/extractor";

describe("createExtractorPort", () => {
  const room: Room = {
    id: "room-1",
    organizationId: "default",
    botId: "00000000-0000-4000-8000-000000000004",
    chatTitle: null,
    enabled: true,
    externalThreadId: "123",
    source: "telegram",
    mode: "ambient",
    config: normalizeRoomConfig({ entitySchemas: ["shopping-list@1"] }),
  };

  test("parses valid shopping-list envelope", async () => {
    const extractor = createExtractorPort({
      llm: {
        async complete() {
          return {
            text: JSON.stringify({
              operations: [
                { op: "create", data: { item: "baguette", qty: 2 } },
              ],
            }),
          };
        },
      },
      model: "test-model",
    });

    const drafts = await extractor.extract("купи 2 багета", room, [], ["m1"]);
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.data.item).toBe("baguette");
  });

  test("retries once with validation errors then returns empty list", async () => {
    let calls = 0;
    const extractor = createExtractorPort({
      llm: {
        async complete() {
          calls += 1;
          if (calls === 1) {
            return { text: JSON.stringify({ operations: [{ op: "create" }] }) };
          }
          return {
            text: JSON.stringify({
              operations: [{ op: "create", data: { item: "bread" } }],
            }),
          };
        },
      },
      model: "test-model",
      progress: {
        async emit() {},
      },
    });

    const drafts = await extractor.extract("add bread", room, [], ["m2"]);
    expect(calls).toBe(2);
    expect(drafts[0]?.data.item).toBe("bread");
  });

  test("writes review queue and action log after double validation failure", async () => {
    const actionLogRows: Record<string, unknown>[] = [];
    const reviewRows: Record<string, unknown>[] = [];

    const db = {
      insert(table: unknown) {
        return {
          values(payload: Record<string, unknown>) {
            if (table === reviewQueue) {
              reviewRows.push(payload);
              return {
                returning() {
                  return Promise.resolve([{ id: "review-1" }]);
                },
              };
            }

            if (table === actionLogs) {
              actionLogRows.push(payload);
            }

            return {
              returning() {
                return Promise.resolve([]);
              },
            };
          },
        };
      },
    };

    const extractor = createExtractorPort({
      db: db as never,
      llm: {
        async complete() {
          return { text: "{not-json" };
        },
      },
      model: "test-model",
      progress: {
        async emit() {},
      },
    });

    const drafts = await extractor.extract("broken", room, [], ["m3"]);
    expect(drafts).toEqual([]);
    expect(reviewRows).toHaveLength(1);
    expect(actionLogRows).toHaveLength(1);
    expect(actionLogRows[0]?.step).toBe("extract_review");
  });
});
