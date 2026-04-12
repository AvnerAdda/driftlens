import type { DriftSignal } from "@driftlens/types";

export interface JsonOutput {
  signals: DriftSignal[];
  summary: {
    total: number;
    errors: number;
    warnings: number;
  };
  errors: string[];
}

export function formatJsonOutput(
  signals: DriftSignal[],
  errors: string[] = [],
): string {
  const errorCount = signals.filter(
    (s) => s.severity === "critical" || s.severity === "high",
  ).length;
  const warnCount = signals.filter((s) => s.severity === "medium").length;

  const output: JsonOutput = {
    signals,
    summary: {
      total: signals.length,
      errors: errorCount,
      warnings: warnCount,
    },
    errors,
  };

  return JSON.stringify(output, null, 2);
}
