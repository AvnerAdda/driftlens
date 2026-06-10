import { readFile } from "node:fs/promises";
import { join } from "node:path";
import YAML from "yaml";
import type {
  DriftSignal,
  DriftlensIgnore,
  SuppressionContext,
  SuppressionEntry,
  InlineSuppression,
  BulkSuppressionEntry,
  Result,
} from "@driftlens/types";
import {
  ok,
  err,
  DriftlensIgnoreSchema,
} from "@driftlens/types";

export interface SuppressionStore {
  ignoreFile: DriftlensIgnore;
  inlineSuppressions: InlineSuppression[];
  bulkSuppressions: BulkSuppressionEntry[];
  configRules: Record<string, string>; // ruleId → "error" | "warn" | "off"
}

export interface SuppressionError {
  code: "parse_error" | "file_not_found" | "validation_error";
  message: string;
}

/**
 * Load and parse a .driftlensignore file from the project root.
 */
export async function loadDriftlensIgnore(
  cwd: string,
): Promise<Result<DriftlensIgnore, SuppressionError>> {
  const filePath = join(cwd, ".driftlensignore");
  let content: string;

  try {
    content = await readFile(filePath, "utf-8");
  } catch {
    // No ignore file is fine — return empty
    return ok({ suppressions: [], renames: [] });
  }

  let parsed: unknown;
  try {
    parsed = YAML.parse(content);
  } catch (e) {
    return err({
      code: "parse_error",
      message: e instanceof Error ? e.message : "Failed to parse .driftlensignore YAML",
    });
  }

  // Handle empty file
  if (parsed === null || parsed === undefined) {
    return ok({ suppressions: [], renames: [] });
  }

  const validation = DriftlensIgnoreSchema.safeParse(parsed);
  if (!validation.success) {
    return err({
      code: "validation_error",
      message: validation.error.issues.map((i) => i.message).join("; "),
    });
  }

  return ok(validation.data);
}

/**
 * Load bulk suppressions from driftlens-suppressions.json.
 */
export async function loadBulkSuppressions(
  cwd: string,
): Promise<BulkSuppressionEntry[]> {
  const filePath = join(cwd, "driftlens-suppressions.json");
  try {
    const content = await readFile(filePath, "utf-8");
    const parsed = JSON.parse(content);
    if (Array.isArray(parsed)) {
      return parsed;
    }
    return [];
  } catch {
    return [];
  }
}

/**
 * Check if a signal's entity pattern matches a suppression entry pattern.
 * Pattern format: "EntityName.propertyName" or "EntityName" (matches all properties).
 */
function matchesEntityPattern(
  signal: DriftSignal,
  pattern: string,
): boolean {
  const parts = pattern.split(".");
  const entityName = parts[0];
  const propertyName = parts[1];

  // Check if any evidence matches
  return signal.evidence.some((ev) => {
    if (ev.entityName !== entityName) return false;
    if (!propertyName) return true; // Entity-level match
    return ev.detail.includes(propertyName);
  });
}

/**
 * Check if a suppression entry has expired.
 */
function isExpired(entry: SuppressionEntry): boolean {
  if (!entry.expires) return false;
  const expiryDate = new Date(entry.expires);
  return expiryDate < new Date();
}

/**
 * Check if a signal is suppressed. Returns suppression context.
 * Checks 4 layers in priority order: inline → ignore-file → config → bulk.
 */
export function isSignalSuppressed(
  signal: DriftSignal,
  store: SuppressionStore,
): SuppressionContext {
  // 1. Check inline suppressions (highest priority)
  for (const inline of store.inlineSuppressions) {
    if (inline.ruleId !== signal.ruleId) continue;
    // Match by source file
    const matchesFile = signal.evidence.some(
      (ev) => ev.sourceFile === inline.filePath,
    );
    if (matchesFile) {
      return {
        suppressed: true,
        source: "inline",
        reason: inline.reason,
      };
    }
  }

  // 2. Check .driftlensignore file
  if (store.ignoreFile.suppressions) {
    for (const entry of store.ignoreFile.suppressions) {
      if (entry.ruleId !== signal.ruleId) continue;
      if (isExpired(entry)) continue;
      if (entry.entityPattern && !matchesEntityPattern(signal, entry.entityPattern)) continue;
      return {
        suppressed: true,
        source: "ignore-file",
        reason: entry.reason,
        expires: entry.expires,
      };
    }
  }

  // 3. Check config rules
  const configLevel = store.configRules[signal.ruleId];
  if (configLevel === "off") {
    return {
      suppressed: true,
      source: "config",
      reason: `Rule ${signal.ruleId} is disabled in config`,
    };
  }

  // 4. Check bulk suppressions
  for (const bulk of store.bulkSuppressions) {
    if (bulk.ruleId !== signal.ruleId) continue;
    if (!matchesEntityPattern(signal, bulk.entityPattern)) continue;
    return {
      suppressed: true,
      source: "bulk",
      reason: `Bulk suppressed on ${bulk.addedAt}`,
    };
  }

  return { suppressed: false };
}

/**
 * Annotate signals with suppression context.
 * Returns two arrays: active signals and suppressed signals.
 */
export function partitionSignals(
  signals: DriftSignal[],
  store: SuppressionStore,
): { active: DriftSignal[]; suppressed: Array<{ signal: DriftSignal; context: SuppressionContext }> } {
  const active: DriftSignal[] = [];
  const suppressed: Array<{ signal: DriftSignal; context: SuppressionContext }> = [];

  for (const signal of signals) {
    const context = isSignalSuppressed(signal, store);
    if (context.suppressed) {
      suppressed.push({ signal, context });
    } else {
      active.push(signal);
    }
  }

  return { active, suppressed };
}

/**
 * Generate bulk suppressions from current signals.
 * Used by --suppress-all flag.
 */
export function generateBulkSuppressions(
  signals: DriftSignal[],
): BulkSuppressionEntry[] {
  const now = new Date().toISOString();
  const entries: BulkSuppressionEntry[] = [];
  const seen = new Set<string>();

  for (const signal of signals) {
    // Create an entity pattern from the first evidence
    const entity = signal.evidence[0]?.entityName ?? "unknown";
    const key = `${signal.ruleId}:${entity}`;
    if (seen.has(key)) continue;
    seen.add(key);

    entries.push({
      ruleId: signal.ruleId,
      entityPattern: entity,
      count: signals.filter(
        (s) => s.ruleId === signal.ruleId && s.evidence[0]?.entityName === entity,
      ).length,
      addedAt: now,
    });
  }

  return entries;
}

/**
 * Find suppression entries in the store that don't match any signals.
 * Used to warn about stale/unused suppressions.
 */
export function findUnusedSuppressions(
  signals: DriftSignal[],
  store: SuppressionStore,
): SuppressionEntry[] {
  const unused: SuppressionEntry[] = [];

  for (const entry of store.ignoreFile.suppressions ?? []) {
    if (isExpired(entry)) continue;
    const anyMatch = signals.some(
      (s) =>
        s.ruleId === entry.ruleId &&
        (!entry.entityPattern || matchesEntityPattern(s, entry.entityPattern)),
    );
    if (!anyMatch) {
      unused.push(entry);
    }
  }

  return unused;
}
