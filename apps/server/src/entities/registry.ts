import type { EntityRef, Room } from "@repo/core/domain/types";
import type { EntityDraft } from "@repo/core/flow/extraction";
import { buildEntityKey } from "@repo/core/flow/extraction";
import { z } from "zod";

const quantitySchema = z.union([
  z.number().positive(),
  z.object({
    amount: z.number().positive(),
    unit: z.string().min(1).optional(),
  }),
]);

export const shoppingItemSchema = z.object({
  item: z.string().min(1),
  qty: quantitySchema.optional(),
});

export const shoppingExtractionEnvelopeSchema = z.object({
  operations: z.array(
    z.object({
      op: z.enum(["create", "update", "cancel"]),
      entityId: z.string().uuid().optional(),
      data: shoppingItemSchema.partial().optional(),
    })
  ),
});

export const projectNoteSchema = z.object({
  title: z.string().min(1),
  body: z.string().optional(),
  status: z.enum(["open", "done"]).optional(),
});

export const projectNoteEnvelopeSchema = z.object({
  operations: z.array(
    z.object({
      op: z.enum(["create", "update", "cancel"]),
      entityId: z.string().uuid().optional(),
      data: projectNoteSchema.partial().optional(),
    })
  ),
});

export const bakeryOrderSchema = z.object({
  product: z.string().min(1),
  qty: z.number().positive(),
  store: z.string().min(1),
  date: z.string().min(1),
  recurring: z.boolean().optional(),
});

export const bakeryOrderEnvelopeSchema = z.object({
  operations: z.array(
    z.object({
      op: z.enum(["create", "update", "cancel"]),
      entityId: z.string().uuid().optional(),
      data: bakeryOrderSchema.partial().optional(),
    })
  ),
});

export type EntityOperation = "create" | "update" | "cancel";

export interface EntityDefinition {
  allowedOperations: readonly EntityOperation[];
  dataSchema: z.ZodType<Record<string, unknown>>;
  deriveKey: (data: Record<string, unknown>) => string;
  entityType: string;
  envelopeSchema: z.ZodType<{ operations: unknown[] }>;
  id: string;
  promptFragment: string;
  renderActive: (entities: EntityRef[]) => string;
  renderConfirmation?: (drafts: EntityDraft[]) => string;
  stakes: "low" | "high";
  version: number;
}

function formatQty(qty: unknown): string {
  if (typeof qty === "number") {
    return String(qty);
  }
  if (
    qty &&
    typeof qty === "object" &&
    "amount" in qty &&
    typeof qty.amount === "number"
  ) {
    const unit =
      "unit" in qty && typeof qty.unit === "string" ? ` ${qty.unit}` : "";
    return `${qty.amount}${unit}`;
  }
  return "?";
}

function renderShoppingList(entities: EntityRef[]): string {
  const active = entities.filter(
    (entity) =>
      entity.entityType === "shopping-item" && entity.status === "active"
  );

  if (active.length === 0) {
    return "Shopping list is empty.";
  }

  return [
    "<b>Shopping list</b>",
    ...active.map((entity) => {
      const item = String(entity.data.item ?? "item");
      const qty = entity.data.qty;
      return qty === undefined ? `• ${item}` : `• ${item} — ${formatQty(qty)}`;
    }),
  ].join("\n");
}

function renderProjectNotes(entities: EntityRef[]): string {
  const active = entities.filter(
    (entity) =>
      entity.entityType === "project-note" && entity.status === "active"
  );

  if (active.length === 0) {
    return "No project notes.";
  }

  return [
    "<b>Project notes</b>",
    ...active.map((entity) => {
      const title = String(entity.data.title ?? "untitled");
      const status = entity.data.status
        ? ` [${String(entity.data.status)}]`
        : "";
      return `• ${title}${status}`;
    }),
  ].join("\n");
}

function renderBakeryOrders(entities: EntityRef[]): string {
  const active = entities.filter(
    (entity) =>
      entity.entityType === "bakery_order" && entity.status === "active"
  );

  if (active.length === 0) {
    return "No pending bakery orders.";
  }

  return [
    "<b>Bakery orders (pending confirmation)</b>",
    ...active.map((entity) => {
      const product = String(entity.data.product ?? "?");
      const qty = String(entity.data.qty ?? "?");
      const store = String(entity.data.store ?? "?");
      const date = String(entity.data.date ?? "?");
      return `• ${product} × ${qty} @ ${store} (${date})`;
    }),
  ].join("\n");
}

export const ENTITY_DEFINITIONS: Record<string, EntityDefinition> = {
  "shopping-list@1": {
    id: "shopping-list",
    version: 1,
    entityType: "shopping-item",
    stakes: "low",
    allowedOperations: ["create", "update", "cancel"],
    promptFragment:
      'Extract shopping list changes. Return JSON {"operations":[{"op":"create|update|cancel","entityId?":"uuid","data?":{"item":"string","qty?":number|{"amount":number,"unit?":"string"}}}]}. ' +
      'When the user replaces one item with another (e.g. "instead of X - Y", "вместо X - Y"), cancel the old item using entityId and create the new item.',
    envelopeSchema: shoppingExtractionEnvelopeSchema,
    dataSchema: shoppingItemSchema,
    deriveKey: (data) => buildEntityKey("shopping-item", data),
    renderActive: renderShoppingList,
  },
  "project-notes@1": {
    id: "project-notes",
    version: 1,
    entityType: "project-note",
    stakes: "low",
    allowedOperations: ["create", "update", "cancel"],
    promptFragment:
      'Extract project notes/tasks. Return JSON {"operations":[{"op":"create|update|cancel","entityId?":"uuid","data?":{"title":"string","body?":"string","status?":"open|done"}}]}.',
    envelopeSchema: projectNoteEnvelopeSchema,
    dataSchema: projectNoteSchema,
    deriveKey: (data) => buildEntityKey("project-note", data),
    renderActive: renderProjectNotes,
  },
  "bakery-order@1": {
    id: "bakery-order",
    version: 1,
    entityType: "bakery_order",
    stakes: "high",
    allowedOperations: ["create", "update", "cancel"],
    promptFragment:
      'Extract bakery orders. Return JSON {"operations":[{"op":"create|update|cancel","entityId?":"uuid","data?":{"product":"string","qty":number,"store":"string","date":"YYYY-MM-DD","recurring?":boolean}}]}.',
    envelopeSchema: bakeryOrderEnvelopeSchema,
    dataSchema: bakeryOrderSchema,
    deriveKey: (data) => buildEntityKey("bakery_order", data),
    renderActive: renderBakeryOrders,
    renderConfirmation: (drafts) =>
      [
        "<b>Confirm bakery order changes?</b>",
        ...drafts.map(
          (draft) =>
            `• ${draft.op} ${draft.entityType}: ${JSON.stringify(draft.data)}`
        ),
        "Reply /confirm to apply or /cancel to discard.",
      ].join("\n"),
  },
};

export function definitionsForRoom(room: Room): EntityDefinition[] {
  const schemaIds = room.config.entitySchemas;
  return schemaIds
    .map((schemaId) => ENTITY_DEFINITIONS[schemaId])
    .filter(
      (definition): definition is EntityDefinition => definition !== undefined
    );
}

export function renderRoomLists(entities: EntityRef[], room: Room): string {
  const definitions = definitionsForRoom(room);
  const sections = definitions
    .map((definition) => definition.renderActive(entities))
    .filter((section) => section.length > 0);

  return sections.length > 0 ? sections.join("\n\n") : "No active items.";
}

export function renderRoomConfirmation(
  room: Room,
  drafts: EntityDraft[]
): string {
  const definitions = definitionsForRoom(room);
  const highStakes = definitions.filter(
    (definition) => definition.stakes === "high"
  );

  if (highStakes.length > 0 && highStakes[0]?.renderConfirmation) {
    const relevant = drafts.filter((draft) =>
      highStakes.some(
        (definition) => definition.entityType === draft.entityType
      )
    );
    if (relevant.length > 0) {
      return highStakes[0].renderConfirmation(relevant);
    }
  }

  return `Found ${drafts.length} proposed change(s). Reply /confirm to apply.`;
}

export function roomRequiresConfirmation(room: Room): boolean {
  return (
    room.config.requireConfirmation ||
    definitionsForRoom(room).some((definition) => definition.stakes === "high")
  );
}
