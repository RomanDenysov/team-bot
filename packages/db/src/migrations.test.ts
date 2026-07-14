import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const migrationsDir = join(import.meta.dir, "migrations");

describe("db migrations", () => {
  test("initial migration includes pgvector and chunk uniqueness", () => {
    const sql = readFileSync(join(migrationsDir, "0000_initial.sql"), "utf8");
    expect(sql).toContain("CREATE EXTENSION IF NOT EXISTS vector");
    expect(sql).toContain("chunks_thread_chunk_idx");
  });

  test("auth migration creates auth tables", () => {
    const sql = readFileSync(join(migrationsDir, "0001_auth.sql"), "utf8");
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "auth_users"');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "auth_sessions"');
  });

  test("organizations migration adds bots, org tables, and room tenancy", () => {
    const sql = readFileSync(
      join(migrationsDir, "0002_organizations.sql"),
      "utf8"
    );
    expect(sql).toContain('"auth_organizations"');
    expect(sql).toContain('"enabled" boolean DEFAULT true NOT NULL');
    expect(sql).toContain('"rooms_bot_external_thread_idx"');
    expect(sql).toContain('ALTER COLUMN "bot_id" SET NOT NULL');
  });
});
