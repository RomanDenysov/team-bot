import { z } from "zod";

export const entityStatusSchema = z.enum(["active", "cancelled"]);

export const entityPatchBodySchema = z.object({
  data: z.record(z.string(), z.unknown()).optional(),
  expectedUpdatedAt: z.iso.datetime().optional(),
  status: entityStatusSchema.optional(),
});

export const roomConfigPatchBodySchema = z.object({
  entitySchemas: z.array(z.string()).optional(),
  requireConfirmation: z.boolean().optional(),
  shadowMode: z.boolean().optional(),
});

export const entityQuerySchema = z.object({
  status: entityStatusSchema.optional(),
  type: z.string().optional(),
});

export const reviewRetryBodySchema = z.object({
  reviewId: z.uuid(),
});

export const bakeryShadowQuerySchema = z.object({
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
});

export type EntityPatchBody = z.infer<typeof entityPatchBodySchema>;
export type RoomConfigPatchBody = z.infer<typeof roomConfigPatchBodySchema>;
