import { describe, expect, test } from "bun:test";
import {
  displayNameFromTelegramChat,
  displayNameFromTelegramUser,
  normalizeTelegramUpdate,
} from "./telegram";

describe("normalizeTelegramUpdate", () => {
  test("converts Telegram unix seconds to epoch milliseconds", async () => {
    const message = await normalizeTelegramUpdate({
      botUserId: 999,
      participantId: "participant-1",
      roomId: "room-1",
      update: {
        update_id: 1,
        message: {
          message_id: 42,
          date: 1_752_568_227,
          chat: { id: 100, type: "private", first_name: "Ada" },
          from: { id: 1, first_name: "Ada" },
          text: "Купить молоко",
        },
      },
    });

    expect(message?.timestamp).toBe(1_752_568_227_000);
    expect(typeof message?.timestamp).toBe("number");
  });
});

describe("displayNameFromTelegramChat", () => {
  test("uses title for groups", () => {
    expect(
      displayNameFromTelegramChat({
        id: -100,
        type: "supergroup",
        title: "Team Chat",
      })
    ).toBe("Team Chat");
  });

  test("uses first_name for private chats", () => {
    expect(
      displayNameFromTelegramChat({
        id: 42,
        type: "private",
        first_name: "Ada",
        last_name: "Lovelace",
      })
    ).toBe("Ada Lovelace");
  });

  test("falls back to chat id", () => {
    expect(
      displayNameFromTelegramChat({
        id: 99,
        type: "channel",
      })
    ).toBe("99");
  });
});

describe("displayNameFromTelegramUser", () => {
  test("joins first and last name", () => {
    expect(
      displayNameFromTelegramUser({
        id: 1,
        first_name: "Grace",
        last_name: "Hopper",
      })
    ).toBe("Grace Hopper");
  });
});
