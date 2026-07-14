import { env } from "../env";

/** True when Telegram should POST updates to our webhook (requires a public HTTPS URL). */
export function usesTelegramWebhook(): boolean {
  if (!env.PUBLIC_URL) {
    return false;
  }

  try {
    const { hostname, protocol } = new URL(env.PUBLIC_URL);
    if (protocol !== "https:" && env.NODE_ENV === "production") {
      return false;
    }
    if (
      env.NODE_ENV !== "production" &&
      (hostname === "localhost" || hostname === "127.0.0.1")
    ) {
      return false;
    }
  } catch {
    return false;
  }

  return true;
}
