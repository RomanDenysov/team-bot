import { sql } from "drizzle-orm";
import type { Database } from "./client";
import journal from "./migrations/meta/_journal.json" with { type: "json" };

export interface MigrationRevisionStatus {
  applied: number;
  expected: number;
  ok: boolean;
}

/** Compares the local migration journal with applied rows in the database. */
export async function getMigrationRevisionStatus(
  db: Database
): Promise<MigrationRevisionStatus> {
  const expected = journal.entries.length;

  try {
    const rows = await db.execute<{ count: string }>(sql`
      select count(*)::text as count from "__drizzle_migrations"
    `);
    const applied = Number(rows[0]?.count ?? 0);
    return { ok: applied >= expected, expected, applied };
  } catch {
    return { ok: false, expected, applied: 0 };
  }
}
