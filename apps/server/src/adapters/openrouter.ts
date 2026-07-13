import type { LLMPort, LLMRequest, LLMResponse } from "@repo/core/ports";

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_TIMEOUT_MS = 30_000;

export interface OpenRouterConfig {
  apiKey: string;
  appName?: string;
  siteUrl?: string;
  timeoutMs?: number;
}

export function createOpenRouterAdapter(config: OpenRouterConfig): LLMPort {
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return {
    async complete(input: LLMRequest): Promise<LLMResponse> {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const response = await fetch(OPENROUTER_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
            "Content-Type": "application/json",
            ...(config.appName ? { "X-Title": config.appName } : {}),
            ...(config.siteUrl ? { "HTTP-Referer": config.siteUrl } : {}),
          },
          body: JSON.stringify({
            model: input.model,
            messages: [
              { role: "system", content: input.system },
              ...input.messages,
            ],
            ...(input.json ? { response_format: { type: "json_object" } } : {}),
          }),
          signal: controller.signal,
        });

        if (!response.ok) {
          const body = await response.text();
          throw new Error(
            `OpenRouter ${response.status}: ${body.slice(0, 200)}`
          );
        }

        const payload = (await response.json()) as {
          choices?: { message?: { content?: string } }[];
        };
        const text = payload.choices?.[0]?.message?.content;

        if (!text) {
          throw new Error("OpenRouter returned empty completion");
        }

        return { text };
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}
