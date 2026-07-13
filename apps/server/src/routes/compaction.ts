import { Hono } from "hono";
import type { AppContext } from "../composition";
import { resolveRoomById } from "../composition";
import { env } from "../env";
import { runCompactionBatch } from "../workers/compaction";

const BEARER_PREFIX = /^Bearer\s+/i;

export function createCompactionRoutes(ctx: AppContext) {
  const app = new Hono();

  app.post("/internal/compaction/run", async (c) => {
    const secret = c.req.header("Authorization")?.replace(BEARER_PREFIX, "");
    if (env.CRON_SECRET && secret !== env.CRON_SECRET) {
      return c.json({ error: "unauthorized" }, 401);
    }

    if (!(ctx.deps?.buffer && ctx.db)) {
      return c.json({ error: "buffer_not_configured" }, 503);
    }

    const db = ctx.db;
    const processed = await runCompactionBatch({
      buffer: ctx.deps.buffer,
      db,
      indexing: ctx.deps.indexing,
      extraction: ctx.deps.extraction,
      entities: ctx.deps.entities,
      progress: ctx.deps.progress,
      store: ctx.deps.store,
      resolveRoom: async (roomId) => resolveRoomById(db, roomId),
    });

    return c.json({ ok: true, processed });
  });

  return app;
}
