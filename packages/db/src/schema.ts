import type { RoomConfigInput } from "@repo/core/domain/types";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

/** bge-m3 embedding size used by EmbeddingPort */
export const EMBEDDING_DIMENSIONS = 1024;

export const sourceEnum = pgEnum("source", ["telegram", "slack", "web"]);
export const roomModeEnum = pgEnum("room_mode", ["ambient", "summoned"]);
export const entityStatusEnum = pgEnum("entity_status", [
  "active",
  "cancelled",
]);

export const rooms = pgTable(
  "rooms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: text("account_id").notNull(),
    externalThreadId: text("external_thread_id").notNull(),
    source: sourceEnum("source").notNull(),
    mode: roomModeEnum("mode").notNull(),
    config: jsonb("config").$type<RoomConfigInput>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("rooms_source_external_thread_idx").on(
      table.source,
      table.externalThreadId
    ),
  ]
);

export const participants = pgTable(
  "participants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    externalUserId: text("external_user_id").notNull(),
    displayName: text("display_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("participants_room_external_user_idx").on(
      table.roomId,
      table.externalUserId
    ),
  ]
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    participantId: uuid("participant_id")
      .notNull()
      .references(() => participants.id, { onDelete: "cascade" }),
    externalMessageId: text("external_message_id").notNull(),
    text: text("text").notNull(),
    isReplyToBot: boolean("is_reply_to_bot").notNull().default(false),
    mentionsBot: boolean("mentions_bot").notNull().default(false),
    /** Nullable: external reply targets may arrive before the parent message is persisted. */
    replyToMessageId: uuid("reply_to_message_id"),
    mentionsParticipantIds: uuid("mentions_participant_ids")
      .array()
      .notNull()
      .default([]),
    isNoise: boolean("is_noise").notNull().default(false),
    indexedAt: timestamp("indexed_at", { withTimezone: true }),
    timestamp: timestamp("timestamp", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("messages_room_external_message_id_idx").on(
      table.roomId,
      table.externalMessageId
    ),
    index("messages_room_id_idx").on(table.roomId),
    index("messages_room_unindexed_idx").on(table.roomId, table.indexedAt),
  ]
);

/** Logical conversation thread — created by indexing after disentangleTier1. */
export const conversationThreads = pgTable(
  "conversation_threads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    /** Earliest message in the thread; assigned by resolveThreadRoot(). */
    rootMessageId: uuid("root_message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    messageIds: uuid("message_ids").array().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("conversation_threads_room_root_idx").on(
      table.roomId,
      table.rootMessageId
    ),
    index("conversation_threads_room_id_idx").on(table.roomId),
  ]
);

export const chunks = pgTable(
  "chunks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    conversationThreadId: uuid("conversation_thread_id")
      .notNull()
      .references(() => conversationThreads.id, { onDelete: "cascade" }),
    chunkIndex: integer("chunk_index").notNull(),
    text: text("text").notNull(),
    embedding: vector("embedding", {
      dimensions: EMBEDDING_DIMENSIONS,
    }).notNull(),
    messageIds: uuid("message_ids").array().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("chunks_room_id_idx").on(table.roomId),
    index("chunks_conversation_thread_id_idx").on(table.conversationThreadId),
    uniqueIndex("chunks_thread_chunk_idx").on(
      table.conversationThreadId,
      table.chunkIndex
    ),
    index("chunks_embedding_idx").using(
      "hnsw",
      table.embedding.op("vector_cosine_ops")
    ),
  ]
);

export const entities = pgTable(
  "entities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    entityType: text("entity_type").notNull(),
    /** Populated by buildEntityKey() at reconcile time — never from model output. */
    dedupeKey: text("dedupe_key").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    status: entityStatusEnum("status").notNull().default("active"),
    sourceMessageIds: uuid("source_message_ids").array().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("entities_room_dedupe_key_idx").on(
      table.roomId,
      table.dedupeKey
    ),
    index("entities_room_id_idx").on(table.roomId),
  ]
);

export const actionLogs = pgTable(
  "action_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    step: text("step").notNull(),
    detail: jsonb("detail").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("action_logs_room_id_idx").on(table.roomId)]
);

export const reviewQueue = pgTable(
  "review_queue",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    entityType: text("entity_type").notNull(),
    transcript: text("transcript").notNull(),
    rawResponse: text("raw_response").notNull(),
    validationErrors: jsonb("validation_errors")
      .$type<Record<string, unknown>[]>()
      .notNull(),
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("review_queue_room_id_idx").on(table.roomId)]
);
