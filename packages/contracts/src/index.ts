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

export const botCreateBodySchema = z.object({
  token: z.string().min(1),
});

export const botPatchBodySchema = z.object({
  enabled: z.boolean(),
});

export const roomPatchBodySchema = z.object({
  enabled: z.boolean(),
});

export type EntityPatchBody = z.infer<typeof entityPatchBodySchema>;
export type RoomConfigPatchBody = z.infer<typeof roomConfigPatchBodySchema>;
export type BotCreateBody = z.infer<typeof botCreateBodySchema>;
export type BotPatchBody = z.infer<typeof botPatchBodySchema>;
export type RoomPatchBody = z.infer<typeof roomPatchBodySchema>;
