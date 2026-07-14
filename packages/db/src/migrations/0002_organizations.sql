-- better-auth organization plugin tables (physical names keep the auth_ prefix)
CREATE TABLE IF NOT EXISTS "auth_organizations" (
  "id" text PRIMARY KEY NOT NULL,
  "name" text NOT NULL,
  "slug" text NOT NULL UNIQUE,
  "logo" text,
  "metadata" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "auth_members" (
  "id" text PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL REFERENCES "auth_organizations"("id") ON DELETE cascade,
  "user_id" text NOT NULL REFERENCES "auth_users"("id") ON DELETE cascade,
  "role" text DEFAULT 'member' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "auth_members_organization_id_idx" ON "auth_members" ("organization_id");
CREATE INDEX IF NOT EXISTS "auth_members_user_id_idx" ON "auth_members" ("user_id");
CREATE UNIQUE INDEX IF NOT EXISTS "auth_members_org_user_idx" ON "auth_members" ("organization_id", "user_id");

CREATE TABLE IF NOT EXISTS "auth_invitations" (
  "id" text PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL REFERENCES "auth_organizations"("id") ON DELETE cascade,
  "email" text NOT NULL,
  "role" text,
  "status" text DEFAULT 'pending' NOT NULL,
  "inviter_id" text NOT NULL REFERENCES "auth_users"("id") ON DELETE cascade,
  "expires_at" timestamp with time zone NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "auth_invitations_organization_id_idx" ON "auth_invitations" ("organization_id");
CREATE INDEX IF NOT EXISTS "auth_invitations_email_idx" ON "auth_invitations" ("email");

-- Active organization scope stored on the session (organization plugin)
ALTER TABLE "auth_sessions" ADD COLUMN IF NOT EXISTS "active_organization_id" text;

-- Bots owned by an organization (tenant)
CREATE TABLE IF NOT EXISTS "bots" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL REFERENCES "auth_organizations"("id") ON DELETE cascade,
  "source" "source" NOT NULL,
  "token" text,
  "external_bot_id" text,
  "username" text,
  "webhook_secret" text,
  "enabled" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "bots_organization_id_idx" ON "bots" ("organization_id");
CREATE UNIQUE INDEX IF NOT EXISTS "bots_source_external_bot_idx" ON "bots" ("source", "external_bot_id");

-- Backfill: turn every existing rooms.account_id into an organization so the
-- rename below preserves referential integrity for pre-existing data.
INSERT INTO "auth_organizations" ("id", "name", "slug", "created_at")
SELECT DISTINCT r."account_id", r."account_id", r."account_id", now()
FROM "rooms" r
WHERE NOT EXISTS (
  SELECT 1 FROM "auth_organizations" o WHERE o."id" = r."account_id"
);

-- rooms: account_id -> organization_id (+ FK), bot_id (required), enabled (dormant by default)
ALTER TABLE "rooms" RENAME COLUMN "account_id" TO "organization_id";
ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "bot_id" uuid REFERENCES "bots"("id") ON DELETE restrict;
ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "enabled" boolean DEFAULT false NOT NULL;

ALTER TABLE "rooms" DROP CONSTRAINT IF EXISTS "rooms_organization_id_auth_organizations_id_fk";
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_organization_id_auth_organizations_id_fk"
  FOREIGN KEY ("organization_id") REFERENCES "auth_organizations"("id") ON DELETE restrict;

INSERT INTO "bots" ("organization_id", "source", "enabled")
SELECT DISTINCT r."organization_id", r."source", true
FROM "rooms" r
WHERE r."bot_id" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "bots" b
    WHERE b."organization_id" = r."organization_id" AND b."source" = r."source"
  );

UPDATE "rooms" r
SET "bot_id" = b."id"
FROM "bots" b
WHERE r."bot_id" IS NULL
  AND b."organization_id" = r."organization_id"
  AND b."source" = r."source";

ALTER TABLE "rooms" ALTER COLUMN "bot_id" SET NOT NULL;

DROP INDEX IF EXISTS "rooms_source_external_thread_idx";
CREATE UNIQUE INDEX IF NOT EXISTS "rooms_bot_external_thread_idx" ON "rooms" ("bot_id", "external_thread_id");
CREATE INDEX IF NOT EXISTS "rooms_organization_id_idx" ON "rooms" ("organization_id");
CREATE INDEX IF NOT EXISTS "rooms_bot_id_idx" ON "rooms" ("bot_id");

-- participants: optional link to a dashboard user
ALTER TABLE "participants" ADD COLUMN IF NOT EXISTS "user_id" text
  REFERENCES "auth_users"("id") ON DELETE set null;

CREATE INDEX IF NOT EXISTS "participants_user_id_idx" ON "participants" ("user_id");
