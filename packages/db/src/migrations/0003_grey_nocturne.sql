ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "chat_title" text;--> statement-breakpoint
ALTER TABLE "bots" ADD COLUMN IF NOT EXISTS "token_suffix" text;
