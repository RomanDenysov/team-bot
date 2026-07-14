import { describe, expect, test } from "bun:test";

describe("usesTelegramWebhook", () => {
  test("returns false without PUBLIC_URL", async () => {
    const previous = process.env.PUBLIC_URL;
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.PUBLIC_URL = "";
    process.env.NODE_ENV = "development";

    const { usesTelegramWebhook } = await import("../telegram/delivery");
    expect(usesTelegramWebhook()).toBe(false);

    process.env.PUBLIC_URL = previous;
    process.env.NODE_ENV = previousNodeEnv;
  });
});
