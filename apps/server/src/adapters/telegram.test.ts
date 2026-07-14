import { describe, expect, test } from "bun:test";
import {
  displayNameFromTelegramChat,
  displayNameFromTelegramUser,
} from "./telegram";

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
