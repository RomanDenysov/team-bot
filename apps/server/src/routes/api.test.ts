import { describe, expect, test } from "bun:test";
import type { Session } from "@repo/auth";
import type { Database } from "@repo/db";
import {
  assertRoomOrgAccess,
  OrgAccessError,
  resolveActiveOrganizationId,
} from "../middleware/org-access";

const ORG_A = "org-a";
const ORG_B = "org-b";
const ROOM_A = "00000000-0000-4000-8000-000000000100";
const USER_A = "user-a";

function createMembershipDb(
  memberships: Record<string, string[]>,
  room: {
    id: string;
    organizationId: string;
    botId: string;
    chatTitle: string | null;
    enabled: boolean;
    externalThreadId: string;
    source: "telegram";
    mode: "ambient";
    config: Record<string, unknown>;
    createdAt: Date;
    updatedAt: Date;
  } | null
): Database {
  return {
    query: {
      rooms: {
        findFirst: async () => room,
        findMany: async () => {
          const allowed = memberships[USER_A] ?? [];
          return room && allowed.includes(room.organizationId) ? [room] : [];
        },
      },
    },
    execute: async () =>
      (memberships[USER_A] ?? []).map((organization_id) => ({
        organization_id,
      })),
  } as unknown as Database;
}

describe("org access", () => {
  test("denies access to another organization's room", async () => {
    const db = createMembershipDb(
      { [USER_A]: [ORG_A] },
      {
        id: ROOM_A,
        organizationId: ORG_B,
        botId: "00000000-0000-4000-8000-000000000020",
        chatTitle: null,
        enabled: true,
        externalThreadId: "-100",
        source: "telegram",
        mode: "ambient",
        config: {},
        createdAt: new Date(),
        updatedAt: new Date(),
      }
    );

    await expect(assertRoomOrgAccess(db, USER_A, ROOM_A)).rejects.toEqual(
      expect.objectContaining({ status: 403, code: "forbidden" })
    );
  });

  test("allows access to a room in the user's organization", async () => {
    const db = createMembershipDb(
      { [USER_A]: [ORG_A] },
      {
        id: ROOM_A,
        organizationId: ORG_A,
        botId: "00000000-0000-4000-8000-000000000020",
        chatTitle: null,
        enabled: true,
        externalThreadId: "-100",
        source: "telegram",
        mode: "ambient",
        config: {},
        createdAt: new Date(),
        updatedAt: new Date(),
      }
    );

    const room = await assertRoomOrgAccess(db, USER_A, ROOM_A);
    expect(room.organizationId).toBe(ORG_A);
  });

  test("returns not_found for missing rooms", async () => {
    const db = createMembershipDb({ [USER_A]: [ORG_A] }, null);

    await expect(
      assertRoomOrgAccess(db, USER_A, ROOM_A)
    ).rejects.toBeInstanceOf(OrgAccessError);
  });
});

describe("resolveActiveOrganizationId", () => {
  function createSessionDb(memberships: string[]) {
    return {
      execute: async () =>
        memberships.map((organization_id) => ({ organization_id })),
    } as unknown as Database;
  }

  test("uses session active organization when member", async () => {
    const db = createSessionDb([ORG_A, ORG_B]);
    const session = { activeOrganizationId: ORG_B } as Session["session"];

    const organizationId = await resolveActiveOrganizationId(
      db,
      session,
      USER_A
    );
    expect(organizationId).toBe(ORG_B);
  });

  test("falls back to sole membership", async () => {
    const db = createSessionDb([ORG_A]);
    const session = { activeOrganizationId: null } as Session["session"];

    const organizationId = await resolveActiveOrganizationId(
      db,
      session,
      USER_A
    );
    expect(organizationId).toBe(ORG_A);
  });

  test("requires active organization for multi-org users", async () => {
    const db = createSessionDb([ORG_A, ORG_B]);
    const session = { activeOrganizationId: null } as Session["session"];

    await expect(
      resolveActiveOrganizationId(db, session, USER_A)
    ).rejects.toEqual(
      expect.objectContaining({
        status: 400,
        code: "active_organization_required",
      })
    );
  });
});
