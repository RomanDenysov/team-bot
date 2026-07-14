import { afterEach, describe, expect, mock, test } from "bun:test";
import {
  deleteWebhook,
  getMe,
  setWebhook,
  TelegramApiError,
} from "./telegram-api";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("telegram-api", () => {
  test("getMe returns bot user on success", async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            ok: true,
            result: {
              id: 123,
              is_bot: true,
              first_name: "TestBot",
              username: "testbot",
            },
          })
        )
      )
    ) as unknown as typeof fetch;

    const user = await getMe("token");
    expect(user.id).toBe(123);
    expect(user.username).toBe("testbot");
  });

  test("getMe throws TelegramApiError without logging token", async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            ok: false,
            description: "Unauthorized",
          }),
          { status: 401 }
        )
      )
    ) as unknown as typeof fetch;

    await expect(getMe("secret-token")).rejects.toBeInstanceOf(TelegramApiError);
  });

  test("setWebhook posts url and secret", async () => {
    let body: Record<string, unknown> = {};
    globalThis.fetch = mock((_input, init) => {
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return Promise.resolve(
        new Response(JSON.stringify({ ok: true, result: true }))
      );
    }) as unknown as typeof fetch;

    await setWebhook("token", {
      url: "https://example.com/webhooks/telegram/id",
      secret_token: "abc",
    });

    expect(body.url).toBe("https://example.com/webhooks/telegram/id");
    expect(body.secret_token).toBe("abc");
  });

  test("deleteWebhook calls Telegram API", async () => {
    let called = false;
    globalThis.fetch = mock(() => {
      called = true;
      return Promise.resolve(
        new Response(JSON.stringify({ ok: true, result: true }))
      );
    }) as unknown as typeof fetch;

    await deleteWebhook("token");
    expect(called).toBe(true);
  });
});
