/**
 * Stateful entity extraction: reconcile model output against existing records
 * via create / update / cancel operations instead of append-only facts.
 */

import {
  normalizeCanonicalId,
  normalizeIdentityText,
  normalizeIsoDate,
} from "../identity/normalize";

export type EntityStatus = "active" | "cancelled";

export type EntityOperation = "create" | "update" | "cancel";

const DEFAULT_IDENTITY_FIELDS = ["title", "name", "item", "label"] as const;

export interface EntityIdentityRule {
  /** When true, values use canonical ID normalization instead of slug. */
  canonicalIds: readonly string[];
  fields: readonly string[];
  /** When true, date fields are normalized to ISO before slugging. */
  normalizeDates: boolean;
}

const DEFAULT_IDENTITY_RULE: EntityIdentityRule = {
  fields: DEFAULT_IDENTITY_FIELDS,
  canonicalIds: [],
  normalizeDates: false,
};

const TYPE_IDENTITY_RULES: Record<string, Partial<EntityIdentityRule>> = {
  task: { fields: ["title"] },
  order: { fields: ["item", "name"], normalizeDates: true },
  "shopping-item": { fields: ["item"] },
  "project-note": { fields: ["title"] },
  bakery_order: {
    fields: ["product", "store", "date"],
    normalizeDates: true,
    canonicalIds: ["store"],
  },
};

function resolveIdentityRule(entityType: string): EntityIdentityRule {
  const override = TYPE_IDENTITY_RULES[entityType] ?? {};
  return {
    fields: override.fields ?? DEFAULT_IDENTITY_RULE.fields,
    canonicalIds: override.canonicalIds ?? DEFAULT_IDENTITY_RULE.canonicalIds,
    normalizeDates:
      override.normalizeDates ?? DEFAULT_IDENTITY_RULE.normalizeDates,
  };
}

/** A typed, schema-validated current-state record (order, task, decision, list item). */
export interface Entity {
  data: Record<string, unknown>;
  dedupeKey: string;
  entityType: string;
  id: string;
  roomId: string;
  sourceMessageIds: string[];
  status: EntityStatus;
  updatedAt: Date;
}

/**
 * One extraction delta from the model. Identity for matching is derived in code
 * via {@link buildEntityKey} — never supplied by the model.
 */
export interface EntityDraft {
  data: Record<string, unknown>;
  /** Target an existing row for update/cancel when identity fields are absent. */
  entityId: string | null;
  entityType: string;
  op: EntityOperation;
  sourceMessageIds: string[];
}

export interface ReconcileResult {
  applied: Entity[];
  errors: ReconcileError[];
}

export type ReconcileErrorCode =
  | "empty_identity"
  | "entity_already_exists"
  | "entity_not_found"
  | "entity_cancelled"
  | "identity_conflict"
  | "unknown_operation";

export interface ReconcileError {
  code: ReconcileErrorCode;
  detail?: string;
  draft: EntityDraft;
}

export function formatReconcileError(error: ReconcileError): string {
  switch (error.code) {
    case "empty_identity":
      return `empty identity: ${error.detail ?? "no identity fields"}`;
    case "entity_already_exists":
      return `entity already exists: ${error.detail ?? "duplicate key"}`;
    case "entity_not_found":
      return `entity not found for ${error.draft.entityType}`;
    case "entity_cancelled":
      return `entity cancelled: ${error.detail ?? error.draft.entityType}`;
    case "identity_conflict":
      return `identity conflict: ${error.detail ?? "key in use"}`;
    case "unknown_operation":
      return `unknown operation: ${error.detail ?? "?"}`;
    default: {
      const _exhaustive: never = error.code;
      return _exhaustive;
    }
  }
}

function normalizeFieldValue(
  field: string,
  value: string,
  rule: EntityIdentityRule
): string {
  if (rule.canonicalIds.includes(field)) {
    return normalizeCanonicalId(value);
  }

  if (rule.normalizeDates && (field === "date" || field.endsWith("Date"))) {
    return normalizeIsoDate(value) ?? normalizeIdentityText(value);
  }

  return normalizeIdentityText(value);
}

/**
 * Build a stable dedupe key from entity type + identity fields in data.
 * Used for create/update matching — never accept a key from model output.
 */
export function buildEntityKey(
  entityType: string,
  data: Record<string, unknown>
): string {
  const rule = resolveIdentityRule(entityType);

  const parts: string[] = [];

  for (const field of rule.fields) {
    const value = data[field];
    if (typeof value !== "string" || value.trim().length === 0) {
      continue;
    }

    const normalized = normalizeFieldValue(field, value, rule);
    if (normalized.length > 0) {
      parts.push(normalized);
    }
  }

  if (parts.length > 0) {
    return `${entityType}:${parts.join(":")}`;
  }

  const fallback = hashStable(data);
  if (!fallback) {
    throw new Error(
      `Cannot derive identity for entity type "${entityType}": no identity fields present`
    );
  }

  return `${entityType}:${fallback}`;
}

/**
 * Apply extraction drafts against existing entities.
 * - create/update: upsert by dedupe key — an existing key merges data in-place
 * - cancel: mark entity cancelled (idempotent)
 */
export function reconcileEntities(
  roomId: string,
  existing: Entity[],
  drafts: EntityDraft[],
  now: Date = new Date()
): ReconcileResult {
  const byKey = new Map<string, Entity>();
  const byId = new Map(existing.map((entity) => [entity.id, entity]));

  for (const entity of existing) {
    byKey.set(entity.dedupeKey, entity);
  }

  const applied: Entity[] = [];
  const errors: ReconcileError[] = [];

  for (const draft of drafts) {
    const current = resolveDraftTarget(draft, byKey, byId);

    switch (draft.op) {
      case "create": {
        let dedupeKey: string;
        try {
          dedupeKey = buildEntityKey(draft.entityType, draft.data);
        } catch (error) {
          errors.push({
            code: "empty_identity",
            draft,
            detail:
              error instanceof Error
                ? error.message
                : "identity derivation failed",
          });
          break;
        }

        if (byKey.has(dedupeKey)) {
          const existingAtKey = byKey.get(dedupeKey);
          if (existingAtKey) {
            upsertExistingEntity(
              existingAtKey,
              draft,
              { ...existingAtKey.data, ...draft.data },
              dedupeKey,
              now,
              byKey,
              byId,
              applied
            );
          }
          break;
        }

        const created: Entity = {
          id: crypto.randomUUID(),
          roomId,
          entityType: draft.entityType,
          dedupeKey,
          data: { ...draft.data },
          status: "active",
          sourceMessageIds: [...draft.sourceMessageIds],
          updatedAt: now,
        };
        byKey.set(dedupeKey, created);
        byId.set(created.id, created);
        applied.push(created);
        break;
      }

      case "update": {
        if (!current) {
          errors.push({
            code: "entity_not_found",
            draft,
          });
          break;
        }
        if (current.status === "cancelled") {
          errors.push({
            code: "entity_cancelled",
            draft,
            detail: current.dedupeKey,
          });
          break;
        }

        const mergedData = { ...current.data, ...draft.data };
        let dedupeKey: string;
        try {
          dedupeKey = buildEntityKey(draft.entityType, mergedData);
        } catch (error) {
          errors.push({
            code: "empty_identity",
            draft,
            detail:
              error instanceof Error
                ? error.message
                : "identity derivation failed",
          });
          break;
        }

        if (dedupeKey !== current.dedupeKey && byKey.has(dedupeKey)) {
          const target = byKey.get(dedupeKey);
          if (target) {
            upsertExistingEntity(
              target,
              draft,
              { ...target.data, ...draft.data },
              dedupeKey,
              now,
              byKey,
              byId,
              applied
            );
          }
          break;
        }

        const updated: Entity = {
          ...current,
          dedupeKey,
          data: mergedData,
          sourceMessageIds: mergeIds(
            current.sourceMessageIds,
            draft.sourceMessageIds
          ),
          updatedAt: now,
        };
        byKey.delete(current.dedupeKey);
        byKey.set(dedupeKey, updated);
        byId.set(updated.id, updated);
        applied.push(updated);
        break;
      }

      case "cancel": {
        if (!current) {
          errors.push({
            code: "entity_not_found",
            draft,
          });
          break;
        }
        if (current.status === "cancelled") {
          break;
        }

        const cancelled: Entity = {
          ...current,
          status: "cancelled",
          sourceMessageIds: mergeIds(
            current.sourceMessageIds,
            draft.sourceMessageIds
          ),
          updatedAt: now,
        };
        byKey.set(current.dedupeKey, cancelled);
        byId.set(cancelled.id, cancelled);
        applied.push(cancelled);
        break;
      }

      default: {
        const _exhaustive: never = draft.op;
        errors.push({
          code: "unknown_operation",
          draft,
          detail: String(_exhaustive),
        });
      }
    }
  }

  return { applied, errors };
}

function resolveDraftTarget(
  draft: EntityDraft,
  byKey: Map<string, Entity>,
  byId: Map<string, Entity>
): Entity | undefined {
  if (draft.entityId !== null) {
    return byId.get(draft.entityId);
  }

  try {
    const dedupeKey = buildEntityKey(draft.entityType, draft.data);
    return byKey.get(dedupeKey);
  } catch {
    return;
  }
}

function hashStable(data: Record<string, unknown>): string {
  const normalized = JSON.stringify(data, Object.keys(data).sort());
  if (!normalized || normalized === "{}") {
    return "";
  }

  let hash = 0;
  for (let index = 0; index < normalized.length; index++) {
    hash = Math.imul(31, hash) + normalized.charCodeAt(index);
  }

  return Math.abs(hash).toString(36);
}

function mergeIds(existing: string[], incoming: string[]): string[] {
  return [...new Set([...existing, ...incoming])];
}

function upsertExistingEntity(
  existing: Entity,
  draft: EntityDraft,
  data: Record<string, unknown>,
  dedupeKey: string,
  now: Date,
  byKey: Map<string, Entity>,
  byId: Map<string, Entity>,
  applied: Entity[]
): Entity {
  if (existing.dedupeKey !== dedupeKey) {
    byKey.delete(existing.dedupeKey);
  }

  const updated: Entity = {
    ...existing,
    dedupeKey,
    data,
    status: "active",
    sourceMessageIds: mergeIds(existing.sourceMessageIds, draft.sourceMessageIds),
    updatedAt: now,
  };

  byKey.set(dedupeKey, updated);
  byId.set(updated.id, updated);
  applied.push(updated);

  return updated;
}
