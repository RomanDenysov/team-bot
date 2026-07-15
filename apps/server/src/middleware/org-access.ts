import type { Session } from "@repo/auth";
import type { RoomConfigInput } from "@repo/core/domain/types";
import { normalizeRoomConfig } from "@repo/core/domain/types";
import type { Database } from "@repo/db";
import { bots, messages, rooms } from "@repo/db/schema";
import { count, desc, eq, inArray, max, sql } from "drizzle-orm";

export class OrgAccessError extends Error {
  status: 400 | 403 | 404;
  code: string;

  constructor(status: 400 | 403 | 404, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export async function getUserOrganizationIds(
  db: Database,
  userId: string
): Promise<string[]> {
  const rows = await db.execute<{ organization_id: string }>(
    sql`SELECT organization_id FROM auth_members WHERE user_id = ${userId}`
  );

  return rows.map((row) => row.organization_id);
}

export async function isOrgMember(
  db: Database,
  userId: string,
  organizationId: string
): Promise<boolean> {
  const organizationIds = await getUserOrganizationIds(db, userId);
  return organizationIds.includes(organizationId);
}

export async function resolveActiveOrganizationId(
  db: Database,
  session: Session["session"],
  userId: string
): Promise<string> {
  const organizationIds = await getUserOrganizationIds(db, userId);

  if (session.activeOrganizationId) {
    if (!organizationIds.includes(session.activeOrganizationId)) {
      throw new OrgAccessError(403, "forbidden");
    }
    return session.activeOrganizationId;
  }

  if (organizationIds.length === 1) {
    return organizationIds[0]!;
  }

  throw new OrgAccessError(400, "active_organization_required");
}

export async function assertRoomOrgAccess(
  db: Database,
  userId: string,
  roomId: string
): Promise<typeof rooms.$inferSelect> {
  const room = await db.query.rooms.findFirst({
    where: eq(rooms.id, roomId),
  });

  if (!room) {
    throw new OrgAccessError(404, "not_found");
  }

  const allowed = await isOrgMember(db, userId, room.organizationId);
  if (!allowed) {
    throw new OrgAccessError(403, "forbidden");
  }

  return room;
}

export async function assertBotOrgAccess(
  db: Database,
  userId: string,
  botId: string,
  organizationId: string
): Promise<typeof bots.$inferSelect> {
  const bot = await db.query.bots.findFirst({
    where: eq(bots.id, botId),
  });

  if (!bot) {
    throw new OrgAccessError(404, "not_found");
  }

  if (bot.organizationId !== organizationId) {
    throw new OrgAccessError(403, "forbidden");
  }

  const allowed = await isOrgMember(db, userId, organizationId);
  if (!allowed) {
    throw new OrgAccessError(403, "forbidden");
  }

  return bot;
}

export interface BotListItem {
  createdAt: Date;
  enabled: boolean;
  id: string;
  roomCount: number;
  tokenSuffix: string | null;
  username: string | null;
}

export async function listBotsForOrganization(
  db: Database,
  organizationId: string
): Promise<BotListItem[]> {
  const rows = await db
    .select({
      id: bots.id,
      username: bots.username,
      enabled: bots.enabled,
      tokenSuffix: bots.tokenSuffix,
      createdAt: bots.createdAt,
      roomCount: count(rooms.id),
    })
    .from(bots)
    .leftJoin(rooms, eq(rooms.botId, bots.id))
    .where(eq(bots.organizationId, organizationId))
    .groupBy(bots.id)
    .orderBy(desc(bots.createdAt));

  return rows.map((row) => ({
    id: row.id,
    username: row.username,
    enabled: row.enabled,
    tokenSuffix: row.tokenSuffix,
    createdAt: row.createdAt,
    roomCount: Number(row.roomCount),
  }));
}

export interface RoomListItem {
  botId: string;
  botUsername: string | null;
  chatTitle: string | null;
  createdAt: Date;
  enabled: boolean;
  entitySchemas: string[];
  externalThreadId: string;
  id: string;
  lastActivityAt: Date | null;
  messageCount: number;
  mode: "ambient" | "summoned";
  source: "telegram" | "slack" | "web";
  updatedAt: Date;
}

export async function listRoomsForOrganization(
  db: Database,
  organizationId: string
): Promise<RoomListItem[]> {
  const rows = await db
    .select({
      id: rooms.id,
      chatTitle: rooms.chatTitle,
      externalThreadId: rooms.externalThreadId,
      mode: rooms.mode,
      enabled: rooms.enabled,
      source: rooms.source,
      config: rooms.config,
      botId: rooms.botId,
      botUsername: bots.username,
      createdAt: rooms.createdAt,
      updatedAt: rooms.updatedAt,
      messageCount: count(messages.id),
      lastActivityAt: max(messages.timestamp),
    })
    .from(rooms)
    .innerJoin(bots, eq(rooms.botId, bots.id))
    .leftJoin(messages, eq(messages.roomId, rooms.id))
    .where(eq(rooms.organizationId, organizationId))
    .groupBy(rooms.id, bots.username)
    .orderBy(desc(rooms.updatedAt));

  return rows.map((row) => ({
    id: row.id,
    chatTitle: row.chatTitle,
    externalThreadId: row.externalThreadId,
    mode: row.mode,
    enabled: row.enabled,
    source: row.source,
    entitySchemas: normalizeRoomConfig(
      (row.config ?? {}) as RoomConfigInput
    ).entitySchemas,
    botId: row.botId,
    botUsername: row.botUsername,
    messageCount: Number(row.messageCount),
    lastActivityAt: row.lastActivityAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

/** @deprecated Use listRoomsForOrganization with resolveActiveOrganizationId */
export async function listRoomsForUser(db: Database, userId: string) {
  const organizationIds = await getUserOrganizationIds(db, userId);
  if (organizationIds.length === 0) {
    return [];
  }

  return db.query.rooms.findMany({
    where: inArray(rooms.organizationId, organizationIds),
    orderBy: (table, { desc: descOp }) => descOp(table.updatedAt),
  });
}
