import { and, count, eq } from "drizzle-orm";
import type { Database } from "./client";
import { bots, rooms } from "./schema";

export type BotRow = typeof bots.$inferSelect;

export interface InsertBotInput {
  enabled?: boolean;
  externalBotId: string;
  organizationId: string;
  source: "telegram" | "slack" | "web";
  token: string;
  tokenSuffix: string;
  username: string | null;
  webhookSecret: string;
}

export async function getBotById(
  db: Database,
  botId: string
): Promise<BotRow | null> {
  const row = await db.query.bots.findFirst({
    where: eq(bots.id, botId),
  });
  return row ?? null;
}

export async function getEnabledBotById(
  db: Database,
  botId: string
): Promise<BotRow | null> {
  const row = await db.query.bots.findFirst({
    where: and(eq(bots.id, botId), eq(bots.enabled, true)),
  });
  return row ?? null;
}

export async function getBotByExternalId(
  db: Database,
  source: "telegram" | "slack" | "web",
  externalBotId: string
): Promise<BotRow | null> {
  const row = await db.query.bots.findFirst({
    where: and(eq(bots.source, source), eq(bots.externalBotId, externalBotId)),
  });
  return row ?? null;
}

export async function insertBot(
  db: Database,
  input: InsertBotInput
): Promise<BotRow> {
  const [row] = await db
    .insert(bots)
    .values({
      organizationId: input.organizationId,
      source: input.source,
      token: input.token,
      externalBotId: input.externalBotId,
      username: input.username,
      webhookSecret: input.webhookSecret,
      tokenSuffix: input.tokenSuffix,
      enabled: input.enabled ?? true,
    })
    .returning();

  if (!row) {
    throw new Error("failed_to_insert_bot");
  }

  return row;
}

export async function deleteBot(db: Database, botId: string): Promise<void> {
  await db.delete(bots).where(eq(bots.id, botId));
}

export async function updateBotEnabled(
  db: Database,
  botId: string,
  enabled: boolean
): Promise<BotRow | null> {
  const [row] = await db
    .update(bots)
    .set({ enabled, updatedAt: new Date() })
    .where(eq(bots.id, botId))
    .returning();

  return row ?? null;
}

export async function countRoomsForBot(
  db: Database,
  botId: string
): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(rooms)
    .where(eq(rooms.botId, botId));

  return Number(row?.value ?? 0);
}

export async function listEnabledTelegramBots(
  db: Database
): Promise<BotRow[]> {
  return db.query.bots.findMany({
    where: and(eq(bots.source, "telegram"), eq(bots.enabled, true)),
  });
}
