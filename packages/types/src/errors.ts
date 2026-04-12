import { z } from "zod";

export const ExtractorErrorCodeSchema = z.enum([
  "file_not_found",
  "parse_error",
  "unsupported_format",
  "file_too_large",
]);
export type ExtractorErrorCode = z.infer<typeof ExtractorErrorCodeSchema>;

export const ExtractorErrorSchema = z.object({
  code: ExtractorErrorCodeSchema,
  message: z.string(),
  sourceFile: z.string(),
  retryable: z.boolean(),
});
export type ExtractorError = z.infer<typeof ExtractorErrorSchema>;

export const AnalysisErrorCodeSchema = z.enum([
  "llm_unavailable",
  "context_too_large",
  "parse_failure",
  "rate_limited",
]);
export type AnalysisErrorCode = z.infer<typeof AnalysisErrorCodeSchema>;

export const AnalysisErrorSchema = z.object({
  code: AnalysisErrorCodeSchema,
  message: z.string(),
  retryable: z.boolean(),
});
export type AnalysisError = z.infer<typeof AnalysisErrorSchema>;
