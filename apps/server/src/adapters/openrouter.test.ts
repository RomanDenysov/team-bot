import { describe, expect, test } from "bun:test";
import { createOpenRouterAdapter } from "../adapters/openrouter";

describe("createOpenRouterAdapter", () => {
  test("maps non-2xx responses to errors", async () => {
    const adapter = createOpenRouterAdapter({
      apiKey: "test-key",
      timeoutMs: 1000,
    });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (() =>
      Promise.resolve(
        new Response("bad gateway", { status: 502 })
      )) as unknown as typeof fetch;

    try {
      await expect(
        adapter.complete({
          system: "test",
          messages: [{ role: "user", content: "hi" }],
          model: "test-model",
          json: false,
        })
      ).rejects.toThrow("OpenRouter 502");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("rejects empty completion shape", async () => {
    const adapter = createOpenRouterAdapter({
      apiKey: "test-key",
      timeoutMs: 1000,
    });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (() =>
      Promise.resolve(
        new Response(JSON.stringify({ choices: [] }), { status: 200 })
      )) as unknown as typeof fetch;

    try {
      await expect(
        adapter.complete({
          system: "test",
          messages: [{ role: "user", content: "hi" }],
          model: "test-model",
          json: false,
        })
      ).rejects.toThrow("empty completion");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
