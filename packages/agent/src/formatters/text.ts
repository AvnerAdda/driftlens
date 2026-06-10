import type { DriftSignal } from "@driftlens/types";

function severityToLevel(severity: string): string {
  switch (severity) {
    case "critical":
    case "high":
      return "error";
    case "medium":
      return "warn";
    case "low":
    default:
      return "info";
  }
}

function colorize(level: string, text: string): string {
  switch (level) {
    case "error":
      return `\x1b[31m${text}\x1b[0m`; // red
    case "warn":
      return `\x1b[33m${text}\x1b[0m`; // yellow
    case "info":
      return `\x1b[2m${text}\x1b[0m`; // dim
    default:
      return text;
  }
}

export interface TextOutputOptions {
  /** Number of low-severity signals hidden from output */
  hiddenLowCount?: number;
  /** Total visible signals before --top slicing (0 if no truncation) */
  totalBeforeTop?: number;
}

export function formatTextOutput(signals: DriftSignal[], options: TextOutputOptions = {}): string {
  if (signals.length === 0) {
    return "";
  }

  // Group signals by source file (first evidence's sourceFile)
  const groups = new Map<string, DriftSignal[]>();
  for (const signal of signals) {
    const sourceFile =
      signal.evidence[0]?.sourceFile ?? "unknown";
    if (!groups.has(sourceFile)) {
      groups.set(sourceFile, []);
    }
    groups.get(sourceFile)!.push(signal);
  }

  const lines: string[] = [];

  for (const [file, fileSignals] of groups) {
    lines.push("");
    lines.push(file);

    for (const signal of fileSignals) {
      const isSuppressed = signal.suppression?.suppressed === true;
      const level = severityToLevel(signal.severity);
      const levelStr = isSuppressed
        ? colorize("info", "[suppressed]")
        : colorize(level, level.padEnd(5));

      let line = `  ${levelStr}  ${signal.description}  ${colorize("info", signal.ruleId)}`;
      if (isSuppressed && signal.suppression?.reason) {
        line += ` ${colorize("info", `(${signal.suppression.reason})`)}`;
      }
      lines.push(line);
    }
  }

  // Summary line — count only unsuppressed signals
  const activeSignals = signals.filter((s) => !s.suppression?.suppressed);
  const suppressedCount = signals.length - activeSignals.length;
  const errorCount = activeSignals.filter(
    (s) => s.severity === "critical" || s.severity === "high",
  ).length;
  const warnCount = activeSignals.filter((s) => s.severity === "medium").length;

  lines.push("");
  if (activeSignals.length > 0) {
    let summary = `\x1b[31m\u2716 ${activeSignals.length} drift issue${activeSignals.length !== 1 ? "s" : ""} (${errorCount} error${errorCount !== 1 ? "s" : ""}, ${warnCount} warning${warnCount !== 1 ? "s" : ""})`;
    if (suppressedCount > 0) {
      summary += `, ${suppressedCount} suppressed`;
    }
    summary += "\x1b[0m";
    lines.push(summary);
  } else if (suppressedCount > 0) {
    lines.push(
      `\x1b[32m\u2713 No active drift (${suppressedCount} suppressed)\x1b[0m`,
    );
  }

  const { hiddenLowCount = 0, totalBeforeTop = 0 } = options;

  if (totalBeforeTop > 0) {
    lines.push(`\x1b[2mShowing top ${activeSignals.length} of ${totalBeforeTop} findings. Run without --top to see all.\x1b[0m`);
  }

  if (hiddenLowCount > 0) {
    lines.push(`\x1b[2m${hiddenLowCount} info-level finding${hiddenLowCount !== 1 ? "s" : ""} hidden (use --verbose)\x1b[0m`);
  }

  return lines.join("\n");
}
