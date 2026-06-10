import type { AnalysisError, DriftSignal, LayerState, Result } from "@driftlens/types";
import { ok } from "@driftlens/types";
import { STATIC_RULES } from "./rules/index.js";
import { createDb008Rule } from "./rules/db008-no-api-representation.js";
import { buildEntityRegistry } from "./entity-registry.js";
import { setActiveRegistry, clearActiveRegistry } from "./entity-resolution.js";

const SEVERITY_ORDER: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

/**
 * Compute a content-based fingerprint for deduplication.
 * Includes evidence provenance so findings from distinct specs or layers remain distinct.
 */
function signalFingerprint(signal: DriftSignal): string {
  const evidenceSignature = signal.evidence
    .map((evidence) => [
      evidence.layer,
      evidence.sourceFile,
      evidence.entityName,
      evidence.detail,
    ].join(":"))
    .join("|");

  return `${signal.ruleId}|${signal.id}|${evidenceSignature}`;
}

/**
 * Deduplicate signals by content fingerprint.
 */
function deduplicateSignals(signals: DriftSignal[]): DriftSignal[] {
  const seen = new Map<string, DriftSignal>();
  for (const signal of signals) {
    const fp = signalFingerprint(signal);
    if (!seen.has(fp)) {
      seen.set(fp, signal);
    }
  }
  return [...seen.values()];
}

/**
 * Collapse DB003 spam into summary signals.
 * When >5 fields of a model are missing from the API schema,
 * replace individual per-field signals with one summary signal.
 */
function collapseDb003Spam(signals: DriftSignal[]): DriftSignal[] {
  // Group DB003 signals by entity pair (source model → target schema)
  const db003Groups = new Map<string, DriftSignal[]>();
  const nonDb003: DriftSignal[] = [];

  for (const s of signals) {
    if (s.ruleId !== "DB003") {
      nonDb003.push(s);
      continue;
    }
    const sourceEntity = s.evidence[0]?.entityName ?? "unknown";
    const targetEntity = s.evidence[1]?.entityName ?? "unknown";
    // Key includes provenance — the same entity pair compared against two
    // different specs is two groups, so summary counts stay per-spec accurate
    const sourceFile = s.evidence[0]?.sourceFile ?? "";
    const targetFile = s.evidence[1]?.sourceFile ?? "";
    const key = `${sourceFile}|${targetFile}|${sourceEntity}→${targetEntity}`;
    if (!db003Groups.has(key)) db003Groups.set(key, []);
    db003Groups.get(key)!.push(s);
  }

  const result = [...nonDb003];

  for (const [, group] of db003Groups) {
    if (group.length <= 5) {
      // Small number of missing fields — keep individual signals
      result.push(...group);
    } else {
      // Many missing fields — collapse to summary
      const sourceEntity = group[0].evidence[0]?.entityName ?? "unknown";
      const targetEntity = group[0].evidence[1]?.entityName ?? "unknown";
      const sourceFile = group[0].evidence[0]?.sourceFile ?? "";
      const targetFile = group[0].evidence[1]?.sourceFile ?? "";
      const fieldNames = group.map((s) => {
        const match = s.id.match(/^DB003-[^-]+-(.+)$/);
        return match?.[1] ?? "unknown";
      });

      result.push({
        id: `DB003-${sourceEntity}-summary`,
        ruleId: "DB003",
        layers: ["database", "api"],
        severity: "medium",
        changeType: "potentially_breaking",
        confidence: 0.8,
        description: `${group.length} fields in Prisma model '${sourceEntity}' have no corresponding property in API schema '${targetEntity}' — API may be a minimal/list view`,
        evidence: [
          {
            layer: "database",
            sourceFile,
            entityName: sourceEntity,
            detail: `Missing fields: ${fieldNames.slice(0, 10).join(", ")}${fieldNames.length > 10 ? ` (+${fieldNames.length - 10} more)` : ""}`,
          },
          {
            layer: "api",
            sourceFile: targetFile,
            entityName: targetEntity,
            detail: `API schema may be a minimal view — consider using a more complete schema variant`,
          },
        ],
        suggestion: `Review whether '${targetEntity}' is the correct API schema for model '${sourceEntity}', or suppress with .driftlensignore if this is intentional`,
      });
    }
  }

  return result;
}

export function detectDrift(layers: LayerState[]): Result<DriftSignal[], AnalysisError> {
  const signals: DriftSignal[] = [];

  // Build entity registry from DB and API layers for precise matching
  const dbLayers = layers.filter((l) => l.layer === "database");
  const apiLayers = layers.filter((l) => l.layer === "api");
  const registry = buildEntityRegistry(dbLayers, apiLayers);

  // Activate registry so findMatchingEntity uses it for DB↔API lookups
  setActiveRegistry(registry);

  try {
    // Run all static rules
    for (const rule of STATIC_RULES) {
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

    // Run DB008 (registry-dependent) if both DB and API layers are present.
    // The registry's unmatched list spans all specs, so invoke once per DB
    // layer rather than once per (db, spec) pair — avoids duplicate signals
    if (dbLayers.length > 0 && apiLayers.length > 0) {
      const db008 = createDb008Rule(registry, apiLayers);
      for (const source of dbLayers) {
        signals.push(...db008.detect(source, apiLayers[0]));
      }
    }
  } finally {
    clearActiveRegistry();
  }

  // Post-processing pipeline: dedup → collapse spam
  let processed = deduplicateSignals(signals);
  processed = collapseDb003Spam(processed);

  // Sort by severity (most severe first)
  processed.sort(
    (a, b) =>
      (SEVERITY_ORDER[a.severity] ?? 99) - (SEVERITY_ORDER[b.severity] ?? 99),
  );

  return ok(processed);
}
