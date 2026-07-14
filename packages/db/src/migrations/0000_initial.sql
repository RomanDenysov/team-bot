CREATE EXTENSION IF NOT EXISTS vector;

DO $$ BEGIN
  CREATE TYPE "public"."source" AS ENUM('telegram', 'slack', 'web');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "public"."room_mode" AS ENUM('ambient', 'summoned');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "public"."entity_status" AS ENUM('active', 'cancelled');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "rooms" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "account_id" text NOT NULL,
  "external_thread_id" text NOT NULL,
  "source" "source" NOT NULL,
  "mode" "room_mode" NOT NULL,
  "config" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "rooms_source_external_thread_idx"
  ON "rooms" ("source", "external_thread_id");

CREATE TABLE IF NOT EXISTS "participants" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "room_id" uuid NOT NULL REFERENCES "rooms"("id") ON DELETE cascade,
  "external_user_id" text NOT NULL,
  "display_name" text NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "participants_room_external_user_idx"
  ON "participants" ("room_id", "external_user_id");

CREATE TABLE IF NOT EXISTS "messages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "room_id" uuid NOT NULL REFERENCES "rooms"("id") ON DELETE cascade,
  "participant_id" uuid NOT NULL REFERENCES "participants"("id") ON DELETE cascade,
  "external_message_id" text NOT NULL,
  "text" text NOT NULL,
  "is_reply_to_bot" boolean DEFAULT false NOT NULL,
  "mentions_bot" boolean DEFAULT false NOT NULL,
  "reply_to_message_id" uuid,
  "mentions_participant_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
  "is_noise" boolean DEFAULT false NOT NULL,
  "indexed_at" timestamptz,
  "timestamp" timestamptz NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "messages_room_external_message_id_idx"
  ON "messages" ("room_id", "external_message_id");
CREATE INDEX IF NOT EXISTS "messages_room_id_idx" ON "messages" ("room_id");
CREATE INDEX IF NOT EXISTS "messages_room_unindexed_idx"
  ON "messages" ("room_id", "indexed_at");

CREATE TABLE IF NOT EXISTS "conversation_threads" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "room_id" uuid NOT NULL REFERENCES "rooms"("id") ON DELETE cascade,
  "root_message_id" uuid NOT NULL REFERENCES "messages"("id") ON DELETE cascade,
  "message_ids" uuid[] NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "conversation_threads_room_root_idx"
  ON "conversation_threads" ("room_id", "root_message_id");
CREATE INDEX IF NOT EXISTS "conversation_threads_room_id_idx"
  ON "conversation_threads" ("room_id");

CREATE TABLE IF NOT EXISTS "chunks" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "room_id" uuid NOT NULL REFERENCES "rooms"("id") ON DELETE cascade,
  "conversation_thread_id" uuid NOT NULL REFERENCES "conversation_threads"("id") ON DELETE cascade,
  "chunk_index" integer NOT NULL,
  "text" text NOT NULL,
  "embedding" vector(1024) NOT NULL,
  "message_ids" uuid[] NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "chunks_room_id_idx" ON "chunks" ("room_id");
CREATE INDEX IF NOT EXISTS "chunks_conversation_thread_id_idx"
  ON "chunks" ("conversation_thread_id");
CREATE UNIQUE INDEX IF NOT EXISTS "chunks_thread_chunk_idx"
  ON "chunks" ("conversation_thread_id", "chunk_index");
CREATE INDEX IF NOT EXISTS "chunks_embedding_idx"
  ON "chunks" USING hnsw ("embedding" vector_cosine_ops);

CREATE TABLE IF NOT EXISTS "entities" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "room_id" uuid NOT NULL REFERENCES "rooms"("id") ON DELETE cascade,
  "entity_type" text NOT NULL,
  "dedupe_key" text NOT NULL,
  "data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "status" "entity_status" DEFAULT 'active' NOT NULL,
  "source_message_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "entities_room_dedupe_key_idx"
  ON "entities" ("room_id", "dedupe_key");
CREATE INDEX IF NOT EXISTS "entities_room_id_idx" ON "entities" ("room_id");

CREATE TABLE IF NOT EXISTS "action_logs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "room_id" uuid NOT NULL REFERENCES "rooms"("id") ON DELETE cascade,
  "step" text NOT NULL,
  "detail" jsonb,
  "created_at" timestamptz DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "action_logs_room_id_idx" ON "action_logs" ("room_id");

CREATE TABLE IF NOT EXISTS "review_queue" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "room_id" uuid NOT NULL REFERENCES "rooms"("id") ON DELETE cascade,
  "entity_type" text NOT NULL,
  "transcript" text NOT NULL,
  "raw_response" text NOT NULL,
  "validation_errors" jsonb NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "review_queue_room_id_idx" ON "review_queue" ("room_id");
