import { getMigrationRevisionStatus } from "@repo/db";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import type { AppContext } from "../composition";
import {
  getEmbeddingWarmState,
  getModelCacheDir,
  warmupEmbedding,
} from "../embedding";
import { env } from "../env";

export function createHealthRoutes(ctx: AppContext) {
  const app = new Hono();

  app.get("/health", async (c) => {
    let dbStatus: "ok" | "not_configured" | "error" = "not_configured";
    let schemaStatus: "ok" | "unknown" | "error" = "unknown";
    let migrationStatus: "ok" | "unknown" | "error" = "unknown";
    let migrationRevision: { applied: number; expected: number } | null = null;

    if (ctx.db) {
      try {
        await ctx.db.execute(sql`select 1`);
        dbStatus = "ok";

        await ctx.db.execute(sql`select to_regclass('public.rooms')`);
        schemaStatus = "ok";

        const revision = await getMigrationRevisionStatus(ctx.db);
        migrationRevision = {
          applied: revision.applied,
          expected: revision.expected,
        };
        migrationStatus = revision.ok ? "ok" : "unknown";
      } catch {
        dbStatus = "error";
        schemaStatus = "error";
        migrationStatus = "error";
      }
    }

    const embedding = getEmbeddingWarmState();

    return c.json({
      ok: dbStatus !== "error",
      liveness: "ok",
      readiness:
        dbStatus === "ok" && schemaStatus === "ok" && migrationStatus === "ok",
      db: dbStatus,
      schema: schemaStatus,
      migrations: migrationStatus,
      migrationRevision,
      embeddings: embedding.state,
      embeddingError: embedding.error,
      modelCacheDir: getModelCacheDir(),
      buffer: env.UPSTASH_REDIS_REST_URL ? "configured" : "not_configured",
      env: env.NODE_ENV,
    });
  });

  app.get("/ready", async (c) => {
    if (!ctx.db) {
      return c.json({ ready: false, reason: "database_not_configured" }, 503);
    }

    try {
      await ctx.db.execute(sql`select 1`);
      const revision = await getMigrationRevisionStatus(ctx.db);
      if (!revision.ok) {
        return c.json(
          {
            ready: false,
            reason: "migrations_out_of_date",
            migrationRevision: revision,
          },
          503
        );
      }

      const embedding = getEmbeddingWarmState();
      if (embedding.state === "error") {
        return c.json(
          {
            ready: false,
            reason: embedding.error ?? "embedding_not_ready",
          },
          503
        );
      }

      return c.json({
        ready: true,
        embeddings: embedding.state,
        migrationRevision: revision,
      });
    } catch (error) {
      return c.json(
        {
          ready: false,
          reason: error instanceof Error ? error.message : "db_unreachable",
        },
        503
      );
    }
  });

  app.post("/internal/embeddings/warmup", async (c) => {
    try {
      await warmupEmbedding();
      return c.json({ ok: true, state: getEmbeddingWarmState() });
    } catch (error) {
      return c.json(
        {
          ok: false,
          error: error instanceof Error ? error.message : "warmup_failed",
        },
        500
      );
    }
  });

  return app;
}
