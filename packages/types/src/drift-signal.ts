import { z } from "zod";
import { SuppressionContextSchema } from "./suppression.js";

export const SeveritySchema = z.enum(["critical", "high", "medium", "low"]);
export type Severity = z.infer<typeof SeveritySchema>;

export const ChangeTypeSchema = z.enum([
  "breaking",
  "potentially_breaking",
  "non_breaking",
  "deprecation",
  "informational",
]);
export type ChangeType = z.infer<typeof ChangeTypeSchema>;

export const EvidenceSchema = z.object({
  layer: z.string(),
  sourceFile: z.string(),
  entityName: z.string(),
  detail: z.string(),
  graphPath: z.array(z.string()).optional(),
});
export type Evidence = z.infer<typeof EvidenceSchema>;

export const DriftSignalSchema = z.object({
  id: z.string(),
  ruleId: z.string(),
  layers: z.tuple([z.string(), z.string()]),
  severity: SeveritySchema,
  changeType: ChangeTypeSchema,
  confidence: z.number().min(0).max(1),
  description: z.string(),
  evidence: z.array(EvidenceSchema),
  suggestion: z.string(),
  suppression: SuppressionContextSchema.optional(),
});
export type DriftSignal = z.infer<typeof DriftSignalSchema>;
