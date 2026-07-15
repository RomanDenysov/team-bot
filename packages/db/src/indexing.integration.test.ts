import { describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { createDb } from "./client";
import { createEntityStore } from "./entities";
import { createIndexing } from "./indexing";
import { bots } from "./schema";
import { createStore } from "./store";

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

const describeIntegration = databaseUrl ? describe : describe.skip;

describeIntegration("db integration", () => {
  const db = databaseUrl ? createDb(databaseUrl) : null;

  test("indexes a thread idempotently", async () => {
    if (!db) {
      throw new Error("database unavailable");
    }

    const embedding = {
      dimensions: 1024,
      async embed(texts: string[]) {
        return texts.map(() => Array.from({ length: 1024 }, () => 0.1));
      },
    };

    const store = createStore(db);
    const indexing = createIndexing(db, embedding);

    await db.execute(sql`
      INSERT INTO auth_organizations (id, name, slug, created_at)
      VALUES ('integration', 'integration', 'integration', now())
      ON CONFLICT (id) DO NOTHING
    `);

    const [bot] = await db
      .insert(bots)
      .values({
        organizationId: "integration",
        source: "web",
        enabled: true,
      })
      .returning();

    if (!bot) {
      throw new Error("failed to create integration bot");
    }

    const room = await store.createRoom({
      organizationId: "integration",
      botId: bot.id,
      chatTitle: null,
      enabled: true,
      externalThreadId: `thread-${crypto.randomUUID()}`,
      source: "web",
      mode: "ambient",
      config: { entitySchemas: [] },
    });

    const participant = await store.upsertParticipant(
      room.id,
      "user-1",
      "Integration User"
    );

    const message = await store.saveMessage({
      roomId: room.id,
      participantId: participant.id,
      externalMessageId: crypto.randomUUID(),
      text: "First message in thread",
      timestamp: Date.now(),
      mentionsBot: false,
      isReplyToBot: false,
      mentionsParticipantIds: [],
      replyToMessageId: null,
    });

    const first = await indexing.indexThread(room.id, message.id, [message.id]);
    const second = await indexing.indexThread(room.id, message.id, [
      message.id,
    ]);

    expect(first.length).toBeGreaterThan(0);
    expect(second.length).toBe(first.length);
  });

  test("reconciles entities transactionally", async () => {
    if (!db) {
      throw new Error("database unavailable");
    }

    const store = createStore(db);
    const entities = createEntityStore(db);

    await db.execute(sql`
      INSERT INTO auth_organizations (id, name, slug, created_at)
      VALUES ('integration', 'integration', 'integration', now())
      ON CONFLICT (id) DO NOTHING
    `);

    const [bot] = await db
      .insert(bots)
      .values({
        organizationId: "integration",
        source: "web",
        enabled: true,
      })
      .returning();

    if (!bot) {
      throw new Error("failed to create integration bot");
    }

    const room = await store.createRoom({
      organizationId: "integration",
      botId: bot.id,
      chatTitle: null,
      enabled: true,
      externalThreadId: `entity-${crypto.randomUUID()}`,
      source: "web",
      mode: "ambient",
      config: { entitySchemas: [] },
    });

    const refs = await entities.reconcile(room.id, [
      {
        op: "create",
        entityType: "shopping-item",
        entityId: null,
        data: { item: "milk" },
        sourceMessageIds: [],
      },
    ]);

    expect(refs).toHaveLength(1);
    expect(refs[0]?.data).toEqual({ item: "milk" });
  });
});
