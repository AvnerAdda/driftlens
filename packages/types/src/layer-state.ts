import { z } from "zod";

export const LayerKindSchema = z.enum([
  "database",
  "api",
  "frontend",
  "infrastructure",
]);
export type LayerKind = z.infer<typeof LayerKindSchema>;

export const PropertySchema = z.object({
  name: z.string(),
  type: z.string(),
  required: z.boolean(),
  metadata: z.record(z.unknown()),
});
export type Property = z.infer<typeof PropertySchema>;

export const EntitySchema = z.object({
  name: z.string(),
  kind: z.string(),
  properties: z.array(PropertySchema),
  metadata: z.record(z.unknown()).optional(),
});
export type Entity = z.infer<typeof EntitySchema>;

export const LayerStateSchema = z.object({
  layer: LayerKindSchema,
  format: z.string(),
  sourceFile: z.string(),
  extractedAt: z.string(),
  entities: z.array(EntitySchema),
  metadata: z.record(z.unknown()),
});
export type LayerState = z.infer<typeof LayerStateSchema>;
