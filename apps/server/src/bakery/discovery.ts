/**
 * Bakery (Kavejo) discovery scaffolding.
 * Run shadow extraction with bakery-order@1 before enabling production writes.
 */

import { normalizeRoomConfig, type RoomConfig } from "@repo/core/domain/types";

export interface BakeryDiscoverySample {
  labeledOrders: {
    product: string;
    qty: number;
    store: string;
    date: string;
    recurring: boolean;
  }[];
  notes: string;
  roomId: string;
  transcript: string;
}

export interface BakeryDiscoveryMetrics {
  correctionRate: number;
  fieldPrecision: Record<string, number>;
  fieldRecall: Record<string, number>;
  shadowRuns: number;
}

export function evaluateBakeryShadowSample(
  predicted: BakeryDiscoverySample["labeledOrders"],
  labeled: BakeryDiscoverySample["labeledOrders"]
): BakeryDiscoveryMetrics {
  const fields = ["product", "qty", "store", "date"] as const;
  const fieldPrecision: Record<string, number> = {};
  const fieldRecall: Record<string, number> = {};

  for (const field of fields) {
    let matches = 0;
    for (const prediction of predicted) {
      const match = labeled.some(
        (truth) => String(prediction[field]) === String(truth[field])
      );
      if (match) {
        matches += 1;
      }
    }

    fieldPrecision[field] =
      predicted.length === 0 ? 0 : matches / predicted.length;
    fieldRecall[field] = labeled.length === 0 ? 0 : matches / labeled.length;
  }

  const totalFields =
    fields.length * Math.max(predicted.length, labeled.length);
  let mismatches = 0;
  for (const truth of labeled) {
    const prediction = predicted.find(
      (item) =>
        item.product === truth.product &&
        item.store === truth.store &&
        item.date === truth.date
    );
    if (!prediction) {
      mismatches += fields.length;
      continue;
    }
    for (const field of fields) {
      if (String(prediction[field]) !== String(truth[field])) {
        mismatches += 1;
      }
    }
  }

  const correctionRate = totalFields === 0 ? 0 : mismatches / totalFields;

  return {
    fieldPrecision,
    fieldRecall,
    correctionRate,
    shadowRuns: 1,
  };
}

export function bakeryRoomConfig(): RoomConfig {
  return normalizeRoomConfig({
    entitySchemas: ["bakery-order@1"],
    extractionStakes: "high",
    requireConfirmation: true,
    shadowMode: true,
  });
}

export function shadowDraftsFromLogs(
  logs: Array<{ detail: Record<string, unknown> | null }>
): Array<{ op: string; entityType: string; data: Record<string, unknown> }> {
  const drafts: Array<{
    op: string;
    entityType: string;
    data: Record<string, unknown>;
  }> = [];

  for (const log of logs) {
    if (log.detail?.shadow !== true) {
      continue;
    }
    const items = log.detail.drafts;
    if (!Array.isArray(items)) {
      continue;
    }
    for (const item of items) {
      if (
        item &&
        typeof item === "object" &&
        "op" in item &&
        "entityType" in item &&
        "data" in item
      ) {
        drafts.push({
          op: String(item.op),
          entityType: String(item.entityType),
          data: item.data as Record<string, unknown>,
        });
      }
    }
  }

  return drafts;
}
