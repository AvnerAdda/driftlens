import type { DriftSignal } from "@driftlens/types";

export interface JsonOutputOptions {
  /** Number of low-severity signals hidden from output */
  hiddenLowCount?: number;
  /** Total visible signals before --top slicing (0 if no truncation) */
  totalBeforeTop?: number;
}

export interface JsonOutput {
  signals: DriftSignal[];
  summary: {
    total: number;
    active: number;
    suppressed: number;
    hiddenLow: number;
    errors: number;
    warnings: number;
  };
  errors: string[];
  skippedChecks: Array<{ check: string; reason: string }>;
}

export function formatJsonOutput(
  signals: DriftSignal[],
  errors: string[] = [],
  skippedChecks: Array<{ check: string; reason: string }> = [],
  options: JsonOutputOptions = {},
): string {
  const activeSignals = signals.filter((s) => !s.suppression?.suppressed);
  const suppressedCount = signals.length - activeSignals.length;

  const errorCount = activeSignals.filter(
    (s) => s.severity === "critical" || s.severity === "high",
  ).length;
  const warnCount = activeSignals.filter((s) => s.severity === "medium").length;

  const output: JsonOutput = {
    signals,
    summary: {
      total: signals.length,
      active: activeSignals.length,
      suppressed: suppressedCount,
      hiddenLow: options.hiddenLowCount ?? 0,
      errors: errorCount,
      warnings: warnCount,
    },
    errors,
    skippedChecks,
  };

  return JSON.stringify(output, null, 2);
}
