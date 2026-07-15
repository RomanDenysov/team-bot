import type { EntityRef, Room } from "@repo/core/domain/types";
import type { EntityDraft } from "@repo/core/flow/extraction";
import type { ExtractionPort, LLMPort, ProgressPort } from "@repo/core/ports";
import type { Database } from "@repo/db";
import { actionLogs, reviewQueue } from "@repo/db/schema";
import { z } from "zod";
import {
  definitionsForRoom,
  type EntityDefinition,
  type EntityOperation,
} from "./registry";

export interface ExtractorConfig {
  db?: Database | null;
  llm: LLMPort;
  model: string;
  progress?: ProgressPort;
}

function envelopeToDrafts(
  definition: EntityDefinition,
  envelope: { operations: unknown[] },
  sourceMessageIds: string[]
): EntityDraft[] {
  const drafts: EntityDraft[] = [];

  for (const operation of envelope.operations) {
    const parsed = z
      .object({
        op: z.enum(["create", "update", "cancel"]),
        entityId: z.string().uuid().optional(),
        data: z.record(z.string(), z.unknown()).optional(),
      })
      .parse(operation);

    if (!definition.allowedOperations.includes(parsed.op as EntityOperation)) {
      throw new Error(
        `Operation ${parsed.op} is not allowed for ${definition.id}`
      );
    }

    if (parsed.op === "cancel") {
      drafts.push({
        op: "cancel",
        entityType: definition.entityType,
        entityId: parsed.entityId ?? null,
        data: parsed.data ?? {},
        sourceMessageIds,
      });
      continue;
    }

    const data = definition.dataSchema.parse(parsed.data ?? {});
    drafts.push({
      op: parsed.op,
      entityType: definition.entityType,
      entityId: parsed.entityId ?? null,
      data,
      sourceMessageIds,
    });
  }

  return drafts;
}

async function extractForDefinition(
  config: ExtractorConfig,
  definition: EntityDefinition,
  transcript: string,
  room: Room,
  existing: EntityRef[],
  sourceMessageIds: string[]
): Promise<EntityDraft[]> {
  const relevant = existing.filter(
    (entity) => entity.entityType === definition.entityType
  );

  const system = [
    definition.promptFragment,
    "Never include dedupe keys.",
    "Use entityId when updating or cancelling an existing row.",
    "When the user corrects or replaces an item, emit cancel/update ops for the old row — do not leave stale active items.",
    `Active entities: ${JSON.stringify(
      relevant.map((entity) => ({
        id: entity.id,
        data: entity.data,
      }))
    )}`,
  ].join("\n");

  let lastRaw = "";
  let lastErrors: string[] = [];

  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await config.llm.complete({
      system:
        attempt === 0
          ? system
          : `${system}\nPrevious JSON was invalid: ${lastErrors.join("; ")}. Return valid JSON only.`,
      messages: [{ role: "user", content: transcript }],
      model: config.model,
      json: true,
    });

    lastRaw = response.text.replace(/```json|```/g, "").trim();

    try {
      const parsed = JSON.parse(lastRaw) as unknown;
      const envelope = definition.envelopeSchema.parse(parsed);
      return envelopeToDrafts(definition, envelope, sourceMessageIds);
    } catch (error) {
      lastErrors = [
        error instanceof Error ? error.message : "validation failed",
      ];
    }
  }

  if (config.db) {
    const [reviewItem] = await config.db
      .insert(reviewQueue)
      .values({
        roomId: room.id,
        entityType: definition.entityType,
        transcript,
        rawResponse: lastRaw,
        validationErrors: lastErrors.map((reason) => ({ reason })),
        status: "pending",
      })
      .returning({ id: reviewQueue.id });

    await config.db.insert(actionLogs).values({
      roomId: room.id,
      step: "extract_review",
      detail: {
        entityType: definition.entityType,
        reviewId: reviewItem?.id ?? null,
        validationErrors: lastErrors,
        transcriptLength: transcript.length,
      },
    });
  }

  await config.progress?.emit(room.id, "extract_review", {
    entityType: definition.entityType,
    validationErrors: lastErrors,
    transcriptLength: transcript.length,
  });

  return [];
}

export function createExtractorPort(config: ExtractorConfig): ExtractionPort {
  return {
    groupOrphans(messages) {
      return Promise.resolve(
        messages.map((message) => ({
          messageIds: [message.externalMessageId],
        }))
      );
    },

    async extract(transcript, room, existing, sourceMessageIds = []) {
      const definitions = definitionsForRoom(room);
      console.info("[llm] extraction starting", {
        roomId: room.id,
        model: config.model,
        definitionCount: definitions.length,
        transcriptLength: transcript.length,
      });

      const drafts: EntityDraft[] = [];

      for (const definition of definitions) {
        const extracted = await extractForDefinition(
          config,
          definition,
          transcript,
          room,
          existing,
          sourceMessageIds
        );
        drafts.push(...extracted);
      }

      console.info("[llm] extraction complete", {
        roomId: room.id,
        model: config.model,
        draftCount: drafts.length,
      });

      return drafts;
    },
  };
}
