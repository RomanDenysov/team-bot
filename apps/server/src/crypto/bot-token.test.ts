import { describe, expect, test } from "bun:test";
import { decryptBotToken, encryptBotToken } from "./bot-token";

const TEST_KEY = Buffer.alloc(32, 7).toString("base64");

describe("bot token crypto", () => {
  test("round-trips bot tokens", () => {
    const plaintext = "123456:ABC-DEF_token";
    const encrypted = encryptBotToken(plaintext, TEST_KEY);
    expect(encrypted.split(":")).toHaveLength(3);
    expect(decryptBotToken(encrypted, TEST_KEY)).toBe(plaintext);
  });
});
