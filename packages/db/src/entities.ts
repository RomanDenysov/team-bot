import type { EntityRef } from "@repo/core/domain/types";
import type { EntityDraft } from "@repo/core/flow/extraction";
import {
  formatReconcileError,
  reconcileEntities,
} from "@repo/core/flow/extraction";
import type { EntityPort } from "@repo/core/ports";
import { and, eq } from "drizzle-orm";
import type { Database } from "./client";
import { entities } from "./schema";

type EntityRow = typeof entities.$inferSelect;

function toEntityRef(row: EntityRow): EntityRef {
  return {
    id: row.id,
    entityType: row.entityType,
    data: row.data,
    status: row.status,
  };
}

export function createEntityStore(db: Database): EntityPort {
  return {
    async listActive(roomId: string): Promise<EntityRef[]> {
      const rows = await db.query.entities.findMany({
        where: and(eq(entities.roomId, roomId), eq(entities.status, "active")),
      });

      return rows.map(toEntityRef);
    },

    async reconcile(
      roomId: string,
      drafts: EntityDraft[]
    ): Promise<EntityRef[]> {
      const existingRows = await db.query.entities.findMany({
        where: eq(entities.roomId, roomId),
      });

      const existing = existingRows.map((row) => ({
        id: row.id,
        roomId: row.roomId,
        entityType: row.entityType,
        dedupeKey: row.dedupeKey,
        data: row.data,
        status: row.status,
        sourceMessageIds: row.sourceMessageIds,
        updatedAt: row.updatedAt,
      }));

      const { applied, errors } = reconcileEntities(roomId, existing, drafts);

      if (errors.length > 0) {
        throw new Error(
          `Entity reconciliation failed: ${errors.map((error) => formatReconcileError(error)).join("; ")}`
        );
      }

      return db.transaction(async (tx) => {
        const refs: EntityRef[] = [];

        for (const entity of applied) {
          const prior = existingRows.find((row) => row.id === entity.id);

          if (prior) {
            const [row] = await tx
              .update(entities)
              .set({
                dedupeKey: entity.dedupeKey,
                data: entity.data,
                status: entity.status,
                sourceMessageIds: entity.sourceMessageIds,
                updatedAt: entity.updatedAt,
              })
              .where(eq(entities.id, prior.id))
              .returning();

            if (row) {
              refs.push(toEntityRef(row));
            }
            continue;
          }

          const [row] = await tx
            .insert(entities)
            .values({
              id: entity.id,
              roomId: entity.roomId,
              entityType: entity.entityType,
              dedupeKey: entity.dedupeKey,
              data: entity.data,
              status: entity.status,
              sourceMessageIds: entity.sourceMessageIds,
              updatedAt: entity.updatedAt,
            })
            .returning();

          if (row) {
            refs.push(toEntityRef(row));
          }
        }

        return refs;
      });
    },
  };
}
