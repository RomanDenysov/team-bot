import { describe, expect, test } from "bun:test";
import { buildEntityKey, type Entity, reconcileEntities } from "./extraction";

const NOW = new Date("2026-01-01T12:00:00Z");

function entity(
  dedupeKey: string,
  data: Record<string, unknown>,
  status: Entity["status"] = "active",
  entityType = "order"
): Entity {
  return {
    id: `entity-${dedupeKey}`,
    roomId: "room-1",
    entityType,
    dedupeKey,
    data,
    status,
    sourceMessageIds: ["msg-1"],
    updatedAt: NOW,
  };
}

describe("buildEntityKey", () => {
  test("derives key from item field for orders", () => {
    expect(buildEntityKey("order", { item: "Latte", qty: 10 })).toBe(
      "order:latte"
    );
  });

  test("derives key from title field for tasks", () => {
    expect(buildEntityKey("task", { title: "Fix deploy", body: "..." })).toBe(
      "task:fix-deploy"
    );
  });

  test("derives key from Cyrillic shopping items", () => {
    expect(buildEntityKey("shopping-item", { item: "Багеты", qty: 10 })).toBe(
      "shopping-item:bagety"
    );
  });
});

describe("reconcileEntities", () => {
  test("creates a new entity with a computed dedupe key", () => {
    const result = reconcileEntities(
      "room-1",
      [],
      [
        {
          op: "create",
          entityType: "order",
          entityId: null,
          data: { item: "latte", qty: 10 },
          sourceMessageIds: ["msg-2"],
        },
      ],
      NOW
    );

    expect(result.errors).toHaveLength(0);
    expect(result.applied).toHaveLength(1);
    expect(result.applied[0]?.dedupeKey).toBe("order:latte");
    expect(result.applied[0]?.data).toEqual({ item: "latte", qty: 10 });
  });

  test("updates an existing entity matched by identity fields", () => {
    const result = reconcileEntities(
      "room-1",
      [entity("order:latte", { item: "latte", qty: 10 })],
      [
        {
          op: "update",
          entityType: "order",
          entityId: null,
          data: { item: "latte", qty: 15 },
          sourceMessageIds: ["msg-3"],
        },
      ],
      NOW
    );

    expect(result.errors).toHaveLength(0);
    expect(result.applied[0]?.data).toEqual({ item: "latte", qty: 15 });
  });

  test("cancels an existing entity by entityId", () => {
    const existing = entity("order:latte", { item: "latte", qty: 10 });
    const result = reconcileEntities(
      "room-1",
      [existing],
      [
        {
          op: "cancel",
          entityType: "order",
          entityId: existing.id,
          data: {},
          sourceMessageIds: ["msg-4"],
        },
      ],
      NOW
    );

    expect(result.errors).toHaveLength(0);
    expect(result.applied[0]?.status).toBe("cancelled");
  });

  test("upserts create when dedupe key already exists", () => {
    const result = reconcileEntities(
      "room-1",
      [entity("order:latte", { item: "latte", qty: 10 })],
      [
        {
          op: "create",
          entityType: "order",
          entityId: null,
          data: { item: "latte", qty: 5 },
          sourceMessageIds: ["msg-5"],
        },
      ],
      NOW
    );

    expect(result.errors).toHaveLength(0);
    expect(result.applied).toHaveLength(1);
    expect(result.applied[0]?.data).toEqual({ item: "latte", qty: 5 });
    expect(result.applied[0]?.id).toBe("entity-order:latte");
  });

  test("upserts identity collision on update into the keyed entity", () => {
    const latte = entity("order:latte", { item: "latte", qty: 10 });
    const baguette = entity("order:baguette", { item: "baguette", qty: 5 });

    const result = reconcileEntities(
      "room-1",
      [latte, baguette],
      [
        {
          op: "update",
          entityType: "order",
          entityId: latte.id,
          data: { item: "baguette", qty: 10 },
          sourceMessageIds: ["msg-7"],
        },
      ],
      NOW
    );

    expect(result.errors).toHaveLength(0);
    expect(result.applied).toHaveLength(1);
    expect(result.applied[0]?.id).toBe(baguette.id);
    expect(result.applied[0]?.data).toEqual({ item: "baguette", qty: 10 });
  });

  test("replaces an item when cancel and create arrive in one batch", () => {
    const milk = entity("shopping-item:milk", { item: "milk" }, "active", "shopping-item");
    const bread = entity("shopping-item:bread", { item: "bread" }, "active", "shopping-item");
    const chocolate = entity(
      "shopping-item:chocolate",
      { item: "chocolate" },
      "active",
      "shopping-item"
    );

    const result = reconcileEntities(
      "room-1",
      [milk, bread, chocolate],
      [
        {
          op: "cancel",
          entityType: "shopping-item",
          entityId: chocolate.id,
          data: {},
          sourceMessageIds: ["msg-replace"],
        },
        {
          op: "create",
          entityType: "shopping-item",
          entityId: null,
          data: { item: "варенье" },
          sourceMessageIds: ["msg-replace"],
        },
      ],
      NOW
    );

    expect(result.errors).toHaveLength(0);
    expect(result.applied).toHaveLength(2);

    const cancelled = result.applied.find(
      (row) => row.id === chocolate.id
    );
    const jam = result.applied.find(
      (row) => row.dedupeKey === "shopping-item:varene"
    );

    expect(cancelled?.status).toBe("cancelled");
    expect(jam?.data).toEqual({ item: "варенье" });
    expect(jam?.status).toBe("active");
  });

  test("updates quantity only for Cyrillic baguette item", () => {
    const existing = entity("order:bagety", { item: "Багеты", qty: 10 });
    const result = reconcileEntities(
      "room-1",
      [existing],
      [
        {
          op: "update",
          entityType: "order",
          entityId: null,
          data: { item: "багеты", qty: 15 },
          sourceMessageIds: ["msg-8"],
        },
      ],
      NOW
    );

    expect(result.errors).toHaveLength(0);
    expect(result.applied[0]?.data).toEqual({ item: "багеты", qty: 15 });
    expect(result.applied[0]?.dedupeKey).toBe("order:bagety");
  });

  test("rejects update on a cancelled entity", () => {
    const result = reconcileEntities(
      "room-1",
      [entity("order:latte", { item: "latte", qty: 10 }, "cancelled")],
      [
        {
          op: "update",
          entityType: "order",
          entityId: null,
          data: { item: "latte", qty: 15 },
          sourceMessageIds: ["msg-6"],
        },
      ],
      NOW
    );

    expect(result.applied).toHaveLength(0);
    expect(result.errors).toHaveLength(1);
  });
});
