import type { Auth, Session } from "@repo/auth";
import {
  bakeryShadowQuerySchema,
  entityPatchBodySchema,
  entityQuerySchema,
  roomConfigPatchBodySchema,
} from "@repo/contracts";
import { normalizeRoomConfig } from "@repo/core/domain/types";
import {
  formatReconcileError,
  reconcileEntities,
} from "@repo/core/flow/extraction";
import {
  actionLogs,
  chunks,
  conversationThreads,
  entities,
  reviewQueue,
  rooms,
} from "@repo/db/schema";
import { and, eq, gte, lte } from "drizzle-orm";
import { Hono } from "hono";
import {
  evaluateBakeryShadowSample,
  shadowDraftsFromLogs,
} from "../bakery/discovery";
import type { AppContext } from "../composition";
import { createExtractorPort } from "../entities/extractor";

interface ApiVariables {
  session: Session["session"] | null;
  user: Session["user"] | null;
}

export function createApiRoutes(ctx: AppContext, auth: Auth | null) {
  const app = new Hono<{ Variables: ApiVariables }>();

  app.use("/api/*", async (c, next) => {
    const path = new URL(c.req.url).pathname;
    if (path.startsWith("/api/auth")) {
      await next();
      return;
    }

    if (!auth) {
      return c.json({ error: "auth_not_configured" }, 503);
    }

    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) {
      return c.json({ error: "unauthorized" }, 401);
    }

    c.set("user", session.user);
    c.set("session", session.session);
    await next();
  });

  app.get("/api/rooms", async (c) => {
    if (!ctx.db) {
      return c.json({ error: "not_configured" }, 503);
    }

    const rows = await ctx.db.query.rooms.findMany({
      orderBy: (table, { desc: descOp }) => descOp(table.updatedAt),
    });

    return c.json({ rooms: rows });
  });

  app.get("/api/rooms/:roomId", async (c) => {
    if (!ctx.db) {
      return c.json({ error: "not_configured" }, 503);
    }

    const roomId = c.req.param("roomId");
    const row = await ctx.db.query.rooms.findFirst({
      where: eq(rooms.id, roomId),
    });

    if (!row) {
      return c.json({ error: "not_found" }, 404);
    }

    return c.json({ room: row });
  });

  app.get("/api/rooms/:roomId/entities", async (c) => {
    if (!ctx.db) {
      return c.json({ error: "not_configured" }, 503);
    }

    const roomId = c.req.param("roomId");
    const query = entityQuerySchema.parse({
      status: c.req.query("status"),
      type: c.req.query("type"),
    });

    const rows = await ctx.db.query.entities.findMany({
      where: and(
        eq(entities.roomId, roomId),
        query.status ? eq(entities.status, query.status) : undefined,
        query.type ? eq(entities.entityType, query.type) : undefined
      ),
    });

    return c.json({ entities: rows });
  });

  app.get("/api/rooms/:roomId/logs", async (c) => {
    if (!ctx.db) {
      return c.json({ error: "not_configured" }, 503);
    }

    const roomId = c.req.param("roomId");
    const rows = await ctx.db.query.actionLogs.findMany({
      where: eq(actionLogs.roomId, roomId),
      orderBy: (table, { desc: descOp }) => descOp(table.createdAt),
      limit: 100,
    });

    return c.json({ logs: rows });
  });

  app.get("/api/rooms/:roomId/review", async (c) => {
    if (!ctx.db) {
      return c.json({ error: "not_configured" }, 503);
    }

    const roomId = c.req.param("roomId");
    const rows = await ctx.db.query.reviewQueue.findMany({
      where: eq(reviewQueue.roomId, roomId),
      orderBy: (table, { desc: descOp }) => descOp(table.createdAt),
    });

    return c.json({ items: rows });
  });

  app.get("/api/rooms/:roomId/threads", async (c) => {
    if (!ctx.db) {
      return c.json({ error: "not_configured" }, 503);
    }

    const roomId = c.req.param("roomId");
    const threads = await ctx.db.query.conversationThreads.findMany({
      where: eq(conversationThreads.roomId, roomId),
      orderBy: (table, { desc: descOp }) => descOp(table.updatedAt),
      limit: 20,
    });

    const threadIds = threads.map((thread) => thread.id);
    const chunkRows =
      threadIds.length === 0
        ? []
        : await ctx.db.query.chunks.findMany({
            where: eq(chunks.roomId, roomId),
            orderBy: (table, { asc }) => asc(table.chunkIndex),
          });

    return c.json({
      threads,
      chunks: chunkRows.filter((chunk) =>
        threadIds.includes(chunk.conversationThreadId)
      ),
    });
  });

  app.get("/api/rooms/:roomId/bakery/shadow-metrics", async (c) => {
    if (!ctx.db) {
      return c.json({ error: "not_configured" }, 503);
    }

    const roomId = c.req.param("roomId");
    const query = bakeryShadowQuerySchema.parse({
      from: c.req.query("from"),
      to: c.req.query("to"),
    });

    const logs = await ctx.db.query.actionLogs.findMany({
      where: and(
        eq(actionLogs.roomId, roomId),
        eq(actionLogs.step, "shadow_extract"),
        query.from
          ? gte(actionLogs.createdAt, new Date(query.from))
          : undefined,
        query.to ? lte(actionLogs.createdAt, new Date(query.to)) : undefined
      ),
      orderBy: (table, { desc: descOp }) => descOp(table.createdAt),
      limit: 200,
    });

    const shadowDrafts = shadowDraftsFromLogs(logs);
    const confirmed = await ctx.db.query.entities.findMany({
      where: and(
        eq(entities.roomId, roomId),
        eq(entities.entityType, "bakery_order")
      ),
    });

    const labeled = confirmed
      .filter((entity) => entity.status === "active")
      .map((entity) => ({
        product: String(entity.data.product ?? ""),
        qty: Number(entity.data.qty ?? 0),
        store: String(entity.data.store ?? ""),
        date: String(entity.data.date ?? ""),
        recurring: Boolean(entity.data.recurring ?? false),
      }));

    const predicted = shadowDrafts
      .filter((draft) => draft.op === "create" || draft.op === "update")
      .map((draft) => ({
        product: String(draft.data.product ?? ""),
        qty: Number(draft.data.qty ?? 0),
        store: String(draft.data.store ?? ""),
        date: String(draft.data.date ?? ""),
        recurring: Boolean(draft.data.recurring ?? false),
      }));

    const metrics = evaluateBakeryShadowSample(predicted, labeled);
    return c.json({
      metrics: {
        ...metrics,
        shadowRuns: logs.length,
      },
      shadowDraftCount: shadowDrafts.length,
      confirmedCount: labeled.length,
    });
  });

  app.patch("/api/rooms/:roomId/entities/:entityId", async (c) => {
    if (!ctx.db) {
      return c.json({ error: "not_configured" }, 503);
    }

    const roomId = c.req.param("roomId");
    const entityId = c.req.param("entityId");
    const body = entityPatchBodySchema.parse(await c.req.json());

    const existing = await ctx.db.query.entities.findFirst({
      where: eq(entities.id, entityId),
    });

    if (!existing || existing.roomId !== roomId) {
      return c.json({ error: "not_found" }, 404);
    }

    if (
      body.expectedUpdatedAt &&
      existing.updatedAt.toISOString() !== body.expectedUpdatedAt
    ) {
      return c.json(
        { error: "conflict", currentUpdatedAt: existing.updatedAt },
        409
      );
    }

    const drafts = [
      body.status === "cancelled"
        ? {
            op: "cancel" as const,
            entityType: existing.entityType,
            entityId: existing.id,
            data: {},
            sourceMessageIds: [],
          }
        : {
            op: "update" as const,
            entityType: existing.entityType,
            entityId: existing.id,
            data: { ...existing.data, ...body.data },
            sourceMessageIds: [],
          },
    ];

    const { applied, errors } = reconcileEntities(
      roomId,
      [
        {
          id: existing.id,
          roomId: existing.roomId,
          entityType: existing.entityType,
          dedupeKey: existing.dedupeKey,
          data: existing.data,
          status: existing.status,
          sourceMessageIds: existing.sourceMessageIds,
          updatedAt: existing.updatedAt,
        },
      ],
      drafts
    );
    if (errors.length > 0) {
      return c.json(
        { errors: errors.map((error) => formatReconcileError(error)) },
        400
      );
    }

    const updated = applied[0];
    if (!updated) {
      return c.json({ error: "no_change" }, 400);
    }

    const [row] = await ctx.db
      .update(entities)
      .set({
        data: updated.data,
        status: updated.status,
        dedupeKey: updated.dedupeKey,
        updatedAt: updated.updatedAt,
      })
      .where(eq(entities.id, entityId))
      .returning();

    await ctx.db.insert(actionLogs).values({
      roomId,
      step: "manual_entity_patch",
      detail: {
        entityId,
        userId: c.get("user")?.id ?? null,
      },
    });

    return c.json({ entity: row });
  });

  app.post("/api/rooms/:roomId/review/:reviewId/retry", async (c) => {
    if (!(ctx.db && ctx.deps?.entities && ctx.deps.llm)) {
      return c.json({ error: "not_configured" }, 503);
    }

    const roomId = c.req.param("roomId");
    const reviewId = c.req.param("reviewId");
    const item = await ctx.db.query.reviewQueue.findFirst({
      where: eq(reviewQueue.id, reviewId),
    });

    if (!item || item.roomId !== roomId) {
      return c.json({ error: "not_found" }, 404);
    }

    const room = await ctx.db.query.rooms.findFirst({
      where: eq(rooms.id, roomId),
    });
    if (!room) {
      return c.json({ error: "room_not_found" }, 404);
    }

    const normalizedRoom = {
      id: room.id,
      accountId: room.accountId,
      externalThreadId: room.externalThreadId,
      source: room.source,
      mode: room.mode,
      config: normalizeRoomConfig(room.config),
    };

    const extractor = createExtractorPort({
      db: ctx.db,
      llm: ctx.deps.llm,
      model: ctx.deps.reasoningModel,
      progress: ctx.deps.progress,
    });

    const existing = await ctx.deps.entities.listActive(roomId);
    const drafts = await extractor.extract(
      item.transcript,
      normalizedRoom,
      existing,
      []
    );

    await ctx.db.insert(actionLogs).values({
      roomId,
      step: "review_retry",
      detail: {
        reviewId,
        userId: c.get("user")?.id ?? null,
        draftCount: drafts.length,
      },
    });

    if (drafts.length > 0) {
      await ctx.deps.entities.reconcile(roomId, drafts);
      await ctx.db
        .update(reviewQueue)
        .set({ status: "resolved" })
        .where(eq(reviewQueue.id, reviewId));
    }

    return c.json({ ok: true, draftCount: drafts.length });
  });

  app.patch("/api/rooms/:roomId/config", async (c) => {
    if (!ctx.db) {
      return c.json({ error: "not_configured" }, 503);
    }

    const roomId = c.req.param("roomId");
    const body = roomConfigPatchBodySchema.parse(await c.req.json());

    const existingRoom = await ctx.db.query.rooms.findFirst({
      where: eq(rooms.id, roomId),
    });

    if (!existingRoom) {
      return c.json({ error: "not_found" }, 404);
    }

    const nextConfig = normalizeRoomConfig({
      ...existingRoom.config,
      ...body,
    });

    const [row] = await ctx.db
      .update(rooms)
      .set({
        config: nextConfig,
        updatedAt: new Date(),
      })
      .where(eq(rooms.id, roomId))
      .returning();

    if (!row) {
      return c.json({ error: "not_found" }, 404);
    }

    ctx.roomCache.set(roomId, {
      id: row.id,
      accountId: row.accountId,
      externalThreadId: row.externalThreadId,
      source: row.source,
      mode: row.mode,
      config: normalizeRoomConfig(row.config),
    });

    return c.json({ room: row });
  });

  return app;
}

export function mountAuthRoutes(app: Hono, auth: Auth | null) {
  if (!auth) {
    return;
  }

  app.on(["POST", "GET"], "/api/auth/*", (c) => auth.handler(c.req.raw));
}
