import { afterEach, describe, expect, mock, test } from "bun:test";
import type { BotRow, Database } from "@repo/db";
import { createTelegramBot, deleteTelegramBot } from "./lifecycle";

const originalFetch = globalThis.fetch;

const ORG_ID = "org-a";
const BOT_ID = "00000000-0000-4000-8000-000000000001";

function createLifecycleDb(): Database {
  const bots: Array<Record<string, unknown>> = [];

  return {
    insert: () => ({
      values: (row: Record<string, unknown>) => ({
        returning: async () => {
          const record = { id: BOT_ID, createdAt: new Date(), ...row };
          bots.push(record);
          return [record];
        },
      }),
    }),
    delete: () => ({
      where: async () => {
        bots.length = 0;
      },
    }),
    query: {
      bots: {
        findFirst: async () => null,
      },
    },
    select: () => ({
      from: () => ({
        where: async () => [{ value: 0 }],
      }),
    }),
  } as unknown as Database;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("createTelegramBot", () => {
  test("returns 400 when Telegram rejects token", async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({ ok: false, description: "Unauthorized" }),
          { status: 401 }
        )
      )
    ) as unknown as typeof fetch;

    await expect(
      createTelegramBot(createLifecycleDb(), ORG_ID, "bad-token")
    ).rejects.toEqual(
      expect.objectContaining({
        status: 400,
        code: "invalid_token",
      })
    );
  });

  test("blocks delete when rooms exist", async () => {
    const db = {
      select: () => ({
        from: () => ({
          where: async () => [{ value: 3 }],
        }),
      }),
    } as unknown as Database;

    const bot = {
      id: BOT_ID,
      token: null,
    } as BotRow;

    await expect(deleteTelegramBot(db, bot)).rejects.toEqual(
      expect.objectContaining({
        status: 409,
        code: "rooms_exist",
      })
    );
  });
});
