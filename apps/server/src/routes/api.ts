import type { Auth, Session } from "@repo/auth";
import {
  bakeryShadowQuerySchema,
  botCreateBodySchema,
  botPatchBodySchema,
  entityPatchBodySchema,
  entityQuerySchema,
  roomConfigPatchBodySchema,
  roomPatchBodySchema,
} from "@repo/contracts";
import { normalizeRoomConfig } from "@repo/core/domain/types";
import {
  formatReconcileError,
  reconcileEntities,
} from "@repo/core/flow/extraction";
import { updateBotEnabled } from "@repo/db";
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
import {
  BotLifecycleError,
  createTelegramBot,
  deleteTelegramBot,
  toSafeBot,
} from "../bots/lifecycle";
import type { AppContext } from "../composition";
import { createExtractorPort } from "../entities/extractor";
import {
  assertBotOrgAccess,
  assertRoomOrgAccess,
  getUserOrganizationIds,
  listBotsForOrganization,
  listRoomsForOrganization,
  OrgAccessError,
  resolveActiveOrganizationId,
} from "../middleware/org-access";

interface ApiVariables {
  session: Session["session"] | null;
  user: Session["user"] | null;
}

function orgAccessResponse(error: unknown) {
  if (error instanceof OrgAccessError) {
    return {
      status: error.status as 400 | 403 | 404,
      body: { error: error.code },
    };
  }
  throw error;
}

function lifecycleResponse(error: unknown) {
  if (error instanceof BotLifecycleError) {
    return {
      status: error.status,
      body: {
        error: error.code,
        message: error.message,
        ...error.details,
      },
    };
  }
  throw error;
}

async function requireActiveOrganization(
  c: {
    get: (key: "session" | "user") => unknown;
    json: (body: unknown, status?: number) => Response;
  },
  db: NonNullable<AppContext["db"]>
) {
  const user = c.get("user") as ApiVariables["user"];
  const session = c.get("session") as ApiVariables["session"];
  if (!(user && session)) {
    return { error: c.json({ error: "unauthorized" }, 401) as Response };
  }

  try {
    return {
      organizationId: await resolveActiveOrganizationId(db, session, user.id),
    };
  } catch (error) {
    const response = orgAccessResponse(error);
    return { error: c.json(response.body, response.status) as Response };
  }
}

async function requireRoomAccess(
  c: {
    get: (key: "user") => ApiVariables["user"];
    json: (body: unknown, status?: number) => Response;
  },
  db: NonNullable<AppContext["db"]>,
  roomId: string
) {
  const user = c.get("user");
  if (!user) {
    return { error: c.json({ error: "unauthorized" }, 401) as Response };
  }

  try {
    return { room: await assertRoomOrgAccess(db, user.id, roomId) };
  } catch (error) {
    const response = orgAccessResponse(error);
    return { error: c.json(response.body, response.status) as Response };
  }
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

  app.get("/api/whoami", async (c) => {
    const user = c.get("user");
    const session = c.get("session");
    if (!(user && session)) {
      return c.json({ error: "unauthorized" }, 401);
    }

    const organizationIds = ctx.db
      ? await getUserOrganizationIds(ctx.db, user.id)
      : [];

    let resolvedOrganizationId: string | null = null;
    if (ctx.db) {
      try {
        resolvedOrganizationId = await resolveActiveOrganizationId(
          ctx.db,
          session,
          user.id
        );
      } catch {
        resolvedOrganizationId = null;
      }
    }

    return c.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
      },
      session: {
        activeOrganizationId: session.activeOrganizationId ?? null,
        resolvedOrganizationId,
      },
      organizationIds,
    });
  });

  app.get("/api/bots", async (c) => {
    if (!ctx.db) {
      return c.json({ error: "not_configured" }, 503);
    }

    const org = await requireActiveOrganization(c, ctx.db);
    if (org.error) {
      return org.error;
    }

    const bots = await listBotsForOrganization(ctx.db, org.organizationId);
    return c.json({ bots });
  });

  app.post("/api/bots", async (c) => {
    if (!ctx.db) {
      return c.json({ error: "not_configured" }, 503);
    }

    const org = await requireActiveOrganization(c, ctx.db);
    if (org.error) {
      return org.error;
    }

    const body = botCreateBodySchema.parse(await c.req.json());

    try {
      const bot = await createTelegramBot(
        ctx.db,
        org.organizationId,
        body.token
      );
      return c.json({ bot }, 201);
    } catch (error) {
      const response = lifecycleResponse(error);
      return c.json(response.body, response.status as 400);
    }
  });

  app.patch("/api/bots/:botId", async (c) => {
    if (!ctx.db) {
      return c.json({ error: "not_configured" }, 503);
    }

    const org = await requireActiveOrganization(c, ctx.db);
    if (org.error) {
      return org.error;
    }

    const botId = c.req.param("botId");
    const user = c.get("user");
    if (!user) {
      return c.json({ error: "unauthorized" }, 401);
    }

    const body = botPatchBodySchema.parse(await c.req.json());

    try {
      const existing = await assertBotOrgAccess(
        ctx.db,
        user.id,
        botId,
        org.organizationId
      );
      const row = await updateBotEnabled(ctx.db, existing.id, body.enabled);
      if (!row) {
        return c.json({ error: "not_found" }, 404);
      }
      return c.json({ bot: toSafeBot(row) });
    } catch (error) {
      const response = orgAccessResponse(error);
      return c.json(response.body, response.status);
    }
  });

  app.delete("/api/bots/:botId", async (c) => {
    if (!ctx.db) {
      return c.json({ error: "not_configured" }, 503);
    }

    const org = await requireActiveOrganization(c, ctx.db);
    if (org.error) {
      return org.error;
    }

    const botId = c.req.param("botId");
    const user = c.get("user");
    if (!user) {
      return c.json({ error: "unauthorized" }, 401);
    }

    try {
      const bot = await assertBotOrgAccess(
        ctx.db,
        user.id,
        botId,
        org.organizationId
      );
      await deleteTelegramBot(ctx.db, bot);
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof BotLifecycleError) {
        const response = lifecycleResponse(error);
        return c.json(response.body, response.status as 400);
      }
      const response = orgAccessResponse(error);
      return c.json(response.body, response.status);
    }
  });

  app.get("/api/rooms", async (c) => {
    if (!ctx.db) {
      return c.json({ error: "not_configured" }, 503);
    }

    const org = await requireActiveOrganization(c, ctx.db);
    if (org.error) {
      return org.error;
    }

    const rows = await listRoomsForOrganization(ctx.db, org.organizationId);
    return c.json({ rooms: rows });
  });

  app.get("/api/rooms/:roomId", async (c) => {
    if (!ctx.db) {
      return c.json({ error: "not_configured" }, 503);
    }

    const user = c.get("user");
    if (!user) {
      return c.json({ error: "unauthorized" }, 401);
    }

    const roomId = c.req.param("roomId");
    try {
      const row = await assertRoomOrgAccess(ctx.db, user.id, roomId);
      return c.json({ room: row });
    } catch (error) {
      const response = orgAccessResponse(error);
      return c.json(response.body, response.status);
    }
  });

  app.get("/api/rooms/:roomId/entities", async (c) => {
    if (!ctx.db) {
      return c.json({ error: "not_configured" }, 503);
    }

    const roomId = c.req.param("roomId");
    const access = await requireRoomAccess(c, ctx.db, roomId);
    if (access.error) {
      return access.error;
    }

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
    const access = await requireRoomAccess(c, ctx.db, roomId);
    if (access.error) {
      return access.error;
    }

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
    const access = await requireRoomAccess(c, ctx.db, roomId);
    if (access.error) {
      return access.error;
    }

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
    const access = await requireRoomAccess(c, ctx.db, roomId);
    if (access.error) {
      return access.error;
    }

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
    const access = await requireRoomAccess(c, ctx.db, roomId);
    if (access.error) {
      return access.error;
    }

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
    const access = await requireRoomAccess(c, ctx.db, roomId);
    if (access.error) {
      return access.error;
    }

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
    const access = await requireRoomAccess(c, ctx.db, roomId);
    if (access.error) {
      return access.error;
    }

    const room = access.room;
    const reviewId = c.req.param("reviewId");
    const item = await ctx.db.query.reviewQueue.findFirst({
      where: eq(reviewQueue.id, reviewId),
    });

    if (!item || item.roomId !== roomId) {
      return c.json({ error: "not_found" }, 404);
    }

    const normalizedRoom = {
      id: room.id,
      organizationId: room.organizationId,
      botId: room.botId,
      chatTitle: room.chatTitle,
      enabled: room.enabled,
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
    const access = await requireRoomAccess(c, ctx.db, roomId);
    if (access.error) {
      return access.error;
    }

    const body = roomConfigPatchBodySchema.parse(await c.req.json());

    const existingRoom = access.room;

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
      organizationId: row.organizationId,
      botId: row.botId,
      chatTitle: row.chatTitle,
      enabled: row.enabled,
      externalThreadId: row.externalThreadId,
      source: row.source,
      mode: row.mode,
      config: normalizeRoomConfig(row.config),
    });

    return c.json({ room: row });
  });

  app.patch("/api/rooms/:roomId", async (c) => {
    if (!ctx.db) {
      return c.json({ error: "not_configured" }, 503);
    }

    const roomId = c.req.param("roomId");
    const access = await requireRoomAccess(c, ctx.db, roomId);
    if (access.error) {
      return access.error;
    }

    const body = roomPatchBodySchema.parse(await c.req.json());

    const [row] = await ctx.db
      .update(rooms)
      .set({
        enabled: body.enabled,
        updatedAt: new Date(),
      })
      .where(eq(rooms.id, roomId))
      .returning();

    if (!row) {
      return c.json({ error: "not_found" }, 404);
    }

    ctx.roomCache.set(roomId, {
      id: row.id,
      organizationId: row.organizationId,
      botId: row.botId,
      chatTitle: row.chatTitle,
      enabled: row.enabled,
      externalThreadId: row.externalThreadId,
      source: row.source,
      mode: row.mode,
      config: normalizeRoomConfig(row.config),
    });

    return c.json({
      room: {
        id: row.id,
        chatTitle: row.chatTitle,
        externalThreadId: row.externalThreadId,
        mode: row.mode,
        enabled: row.enabled,
        botId: row.botId,
        updatedAt: row.updatedAt,
      },
    });
  });

  return app;
}

export function mountAuthRoutes(app: Hono, auth: Auth | null) {
  if (!auth) {
    return;
  }

  app.on(["POST", "GET"], "/api/auth/*", (c) => auth.handler(c.req.raw));
}
