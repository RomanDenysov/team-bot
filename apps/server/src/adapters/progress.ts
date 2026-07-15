import type { ProgressPort } from "@repo/core/ports";
import type { Database } from "@repo/db";
import { actionLogs } from "@repo/db/schema";

export interface ProgressConfig {
  db?: Database | null;
  publish?: (roomId: string, step: string, detail?: unknown) => Promise<void>;
}

const SENSITIVE_KEYS = new Set([
  "transcript",
  "rawResponse",
  "password",
  "token",
  "apiKey",
]);

function redactDetail(detail: unknown): Record<string, unknown> | null {
  if (detail === undefined) {
    return null;
  }

  const serialized = JSON.parse(JSON.stringify(detail)) as unknown;

  if (Array.isArray(serialized)) {
    return { items: serialized };
  }

  if (!serialized || typeof serialized !== "object") {
    return { value: String(serialized) };
  }

  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(serialized)) {
    if (SENSITIVE_KEYS.has(key)) {
      output[key] = "[redacted]";
      continue;
    }
    output[key] = value;
  }

  return output;
}

async function publishRealtime(
  url: string,
  token: string,
  roomId: string,
  step: string,
  detail?: unknown
): Promise<void> {
  await fetch(`${url}/publish`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      channel: `room:${roomId}`,
      event: step,
      data: redactDetail(detail) ?? {},
    }),
  });
}

export function createProgressPort(config: ProgressConfig): ProgressPort {
  const realtimeUrl = process.env.UPSTASH_REALTIME_URL;
  const realtimeToken = process.env.UPSTASH_REALTIME_TOKEN;

  return {
    async emit(roomId, step, detail) {
      const safeDetail = redactDetail(detail);

      if (config.db) {
        await config.db.insert(actionLogs).values({
          roomId,
          step,
          detail: safeDetail,
        });
      }

      if (config.publish) {
        await config.publish(roomId, step, safeDetail ?? undefined);
      }

      if (realtimeUrl && realtimeToken) {
        try {
          await publishRealtime(
            realtimeUrl,
            realtimeToken,
            roomId,
            step,
            safeDetail ?? undefined
          );
        } catch (error) {
          console.warn("[progress] realtime publish failed", error);
        }
      }

      if (process.env.NODE_ENV !== "production") {
        console.info(
          `[progress] ${roomId} ${step}`,
          safeDetail === null ? "" : JSON.stringify(safeDetail)
        );
      }
    },
  };
}
