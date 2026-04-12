import type { AnalysisError, DriftSignal, LayerState, Result } from "@driftlens/types";
import { ok } from "@driftlens/types";
import { ALL_RULES } from "./rules/index.js";

const SEVERITY_ORDER: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export function detectDrift(layers: LayerState[]): Result<DriftSignal[], AnalysisError> {
  const signals: DriftSignal[] = [];

  for (const rule of ALL_RULES) {
    // Find all source/target layer pairs that match this rule
    const sourceLayers = layers.filter((l) =>
      rule.sourceLayers.includes(l.layer),
    );
    const targetLayers = layers.filter((l) =>
      rule.targetLayers.includes(l.layer),
    );

    for (const source of sourceLayers) {
      for (const target of targetLayers) {
        if (source === target) continue;
        signals.push(...rule.detect(source, target));
      }
    }
  }

  // Sort by severity (most severe first)
  signals.sort(
    (a, b) =>
      (SEVERITY_ORDER[a.severity] ?? 99) - (SEVERITY_ORDER[b.severity] ?? 99),
  );

  return ok(signals);
}
