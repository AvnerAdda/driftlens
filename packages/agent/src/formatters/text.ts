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

export function formatTextOutput(signals: DriftSignal[]): string {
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
      const level = severityToLevel(signal.severity);
      const levelStr = colorize(level, level.padEnd(5));
      lines.push(
        `  ${levelStr}  ${signal.description}  ${colorize("info", signal.ruleId)}`,
      );
    }
  }

  // Summary line
  const errorCount = signals.filter(
    (s) => s.severity === "critical" || s.severity === "high",
  ).length;
  const warnCount = signals.filter((s) => s.severity === "medium").length;

  lines.push("");
  lines.push(
    `\x1b[31m\u2716 ${signals.length} drift issue${signals.length !== 1 ? "s" : ""} (${errorCount} error${errorCount !== 1 ? "s" : ""}, ${warnCount} warning${warnCount !== 1 ? "s" : ""})\x1b[0m`,
  );

  return lines.join("\n");
}
