import type { TelegramUpdate } from "../adapters/telegram";

export class TelegramApiError extends Error {
  description: string;
  status: number;

  constructor(description: string, status: number) {
    super(description);
    this.description = description;
    this.status = status;
  }
}

export interface TelegramBotUser {
  first_name: string;
  id: number;
  is_bot: boolean;
  username?: string;
}

interface TelegramApiResponse<T> {
  description?: string;
  ok: boolean;
  result?: T;
}

async function callTelegramApi<T>(
  token: string,
  method: string,
  body?: Record<string, unknown>
): Promise<T> {
  const response = await fetch(
    `https://api.telegram.org/bot${token}/${method}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    }
  );

  let payload: TelegramApiResponse<T>;
  try {
    payload = (await response.json()) as TelegramApiResponse<T>;
  } catch {
    throw new TelegramApiError(
      `Telegram API returned ${response.status}`,
      response.status
    );
  }

  if (!payload.ok) {
    throw new TelegramApiError(
      payload.description ?? `Telegram API error (${response.status})`,
      response.status
    );
  }

  if (payload.result === undefined) {
    throw new TelegramApiError("Telegram API returned no result", response.status);
  }

  return payload.result;
}

export async function getMe(token: string): Promise<TelegramBotUser> {
  return callTelegramApi<TelegramBotUser>(token, "getMe");
}

export interface SetWebhookOptions {
  secret_token: string;
  url: string;
}

export async function setWebhook(
  token: string,
  options: SetWebhookOptions
): Promise<void> {
  await callTelegramApi<boolean>(token, "setWebhook", {
    url: options.url,
    secret_token: options.secret_token,
    allowed_updates: ["message", "edited_message"],
  });
}

export async function deleteWebhook(token: string): Promise<void> {
  await callTelegramApi<boolean>(token, "deleteWebhook", {
    drop_pending_updates: false,
  });
}

export interface GetUpdatesOptions {
  allowed_updates?: string[];
  offset?: number;
  timeout?: number;
}

export async function getUpdates(
  token: string,
  options: GetUpdatesOptions = {}
): Promise<TelegramUpdate[]> {
  const result = await callTelegramApi<TelegramUpdate[]>(token, "getUpdates", {
    offset: options.offset,
    timeout: options.timeout ?? 25,
    allowed_updates: options.allowed_updates ?? ["message", "edited_message"],
  });
  return result;
}
