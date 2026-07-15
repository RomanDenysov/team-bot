import { z } from "zod";

function optionalString() {
  return z.preprocess((value) => {
    if (typeof value !== "string" || value.trim().length === 0) {
      return;
    }
    return value;
  }, z.string().min(1).optional());
}

function optionalUrl() {
  return z.preprocess((value) => {
    if (typeof value !== "string" || value.trim().length === 0) {
      return;
    }
    return value;
  }, z.url().optional());
}

function optionalPositiveInt() {
  return z.preprocess((value) => {
    if (value === undefined || value === null || value === "") {
      return;
    }
    return Number(value);
  }, z.number().int().positive().optional());
}

const envSchema = z
  .object({
    DATABASE_URL: optionalUrl(),
    MODEL_CACHE_DIR: optionalString(),
    RAILWAY_VOLUME_MOUNT_PATH: optionalString(),
    NODE_ENV: z
      .enum(["development", "production", "test"])
      .default("development"),
    PORT: z.coerce.number().int().positive().default(3002),
    TELEGRAM_BOT_TOKEN: optionalString(),
    TELEGRAM_WEBHOOK_SECRET: optionalString(),
    TELEGRAM_BOT_USER_ID: optionalPositiveInt(),
    TELEGRAM_BOT_USERNAME: optionalString(),
    OPENROUTER_API_KEY: optionalString(),
    OPENROUTER_MODEL: z.string().min(1).default("openrouter/free"),
    UPSTASH_REDIS_REST_URL: optionalUrl(),
    UPSTASH_REDIS_REST_TOKEN: optionalString(),
    UPSTASH_REALTIME_URL: optionalUrl(),
    UPSTASH_REALTIME_TOKEN: optionalString(),
    CRON_SECRET: optionalString(),
    BOT_TOKEN_ENCRYPTION_KEY: optionalString(),
    DEFAULT_ORGANIZATION_ID: z.string().min(1).default("default"),
    BUFFER_SILENCE_MS: z.preprocess((value) => {
      if (value === undefined || value === null || value === "") {
        const nodeEnv = process.env.NODE_ENV ?? "development";
        return nodeEnv === "development" ? 30_000 : 300_000;
      }
      return Number(value);
    }, z.number().int().positive()),
    BUFFER_MAX_CHARS: z.coerce.number().int().positive().default(8000),
    BUFFER_LEASE_MS: z.coerce.number().int().positive().default(60_000),
    BUFFER_RETRY_MS: z.coerce.number().int().positive().default(30_000),
    BETTER_AUTH_SECRET: z.preprocess((value) => {
      if (typeof value !== "string" || value.trim().length === 0) {
        return;
      }
      return value;
    }, z.string().min(32).optional()),
    BETTER_AUTH_URL: optionalUrl(),
    WEB_APP_URL: optionalUrl(),
    PUBLIC_URL: optionalUrl(),
    AUTH_ALLOW_SIGN_UP: z
      .enum(["true", "false"])
      .default("true")
      .transform((value) => value === "true"),
    AUTH_SEED_EMAIL: z.preprocess((value) => {
      if (typeof value !== "string" || value.trim().length === 0) {
        return;
      }
      return value;
    }, z.string().email().optional()),
    AUTH_SEED_PASSWORD: z.preprocess((value) => {
      if (typeof value !== "string" || value.trim().length === 0) {
        return;
      }
      return value;
    }, z.string().min(8).optional()),
  })
  .superRefine((value, ctx) => {
    if (value.NODE_ENV === "production") {
      const required: Array<keyof typeof value> = [
        "DATABASE_URL",
        "BOT_TOKEN_ENCRYPTION_KEY",
        "OPENROUTER_API_KEY",
        "BETTER_AUTH_SECRET",
        "BETTER_AUTH_URL",
        "WEB_APP_URL",
        "PUBLIC_URL",
      ];

      for (const key of required) {
        if (!value[key]) {
          ctx.addIssue({
            code: "custom",
            message: `${String(key)} is required in production`,
            path: [key],
          });
        }
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    throw new Error(`Invalid environment: ${parsed.error.message}`);
  }

  return parsed.data;
}

export const env = loadEnv();
