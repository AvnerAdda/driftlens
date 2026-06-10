import { z } from "zod";

export const SuppressionSourceSchema = z.enum([
  "inline",
  "ignore-file",
  "config",
  "bulk",
]);
export type SuppressionSource = z.infer<typeof SuppressionSourceSchema>;

export const SuppressionEntrySchema = z.object({
  ruleId: z.string(),
  entityPattern: z.string().optional(),
  reason: z.string().optional(),
  expires: z.string().optional(),
});
export type SuppressionEntry = z.infer<typeof SuppressionEntrySchema>;

export const RenameEntrySchema = z.object({
  from: z.string(),
  to: z.string(),
  reason: z.string().optional(),
});
export type RenameEntry = z.infer<typeof RenameEntrySchema>;

export const DriftlensIgnoreSchema = z.object({
  suppressions: z.array(SuppressionEntrySchema).optional(),
  renames: z.array(RenameEntrySchema).optional(),
});
export type DriftlensIgnore = z.infer<typeof DriftlensIgnoreSchema>;

export const SuppressionContextSchema = z.object({
  suppressed: z.boolean(),
  source: SuppressionSourceSchema.optional(),
  reason: z.string().optional(),
  expires: z.string().optional(),
});
export type SuppressionContext = z.infer<typeof SuppressionContextSchema>;

export const InlineSuppressionSchema = z.object({
  filePath: z.string(),
  ruleId: z.string(),
  reason: z.string().optional(),
});
export type InlineSuppression = z.infer<typeof InlineSuppressionSchema>;

export const BulkSuppressionEntrySchema = z.object({
  ruleId: z.string(),
  entityPattern: z.string(),
  count: z.number(),
  addedAt: z.string(),
});
export type BulkSuppressionEntry = z.infer<typeof BulkSuppressionEntrySchema>;
