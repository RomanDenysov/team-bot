import { describe, expect, test } from "bun:test";
import {
  type EntityRef,
  normalizeRoomConfig,
  type Room,
} from "@repo/core/domain/types";
import { renderRoomLists } from "../entities/registry";

describe("entity registry", () => {
  const room: Room = {
    id: "room-1",
    organizationId: "default",
    botId: "00000000-0000-4000-8000-000000000005",
    chatTitle: null,
    enabled: true,
    externalThreadId: "123",
    source: "telegram",
    mode: "ambient",
    config: normalizeRoomConfig({
      entitySchemas: ["shopping-list@1", "project-notes@1"],
    }),
  };

  test("renders multiple schema sections", () => {
    const entities: EntityRef[] = [
      {
        id: "1",
        entityType: "shopping-item",
        status: "active",
        data: { item: "baguette", qty: 10 },
      },
      {
        id: "2",
        entityType: "project-note",
        status: "active",
        data: { title: "Ship dashboard", status: "open" },
      },
    ];

    const rendered = renderRoomLists(entities, room);
    expect(rendered).toContain("Shopping list");
    expect(rendered).toContain("Project notes");
  });
});
