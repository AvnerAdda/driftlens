import type { Entity, LayerState, Property } from "@driftlens/types";
import type { EntityRegistry } from "./entity-registry.js";
import { shouldSkipEntityMatching, extractCoreEntityName, isExternalProviderEntity } from "./schema-classification.js";
import { areTypesCompatible } from "./type-mapping.js";

// Module-level registry set by detectDrift before running rules
let activeRegistry: EntityRegistry | undefined;

export function setActiveRegistry(registry: EntityRegistry): void {
  activeRegistry = registry;
}

export function clearActiveRegistry(): void {
  activeRegistry = undefined;
}

export function normalizeEntityName(name: string): string {
  // Convert to lowercase for comparison
  // Handle PascalCase, camelCase, snake_case, kebab-case
  return name
    .replace(/([a-z])([A-Z])/g, "$1_$2")
    .replace(/[-\s]/g, "_")
    .toLowerCase();
}

/**
 * Dice coefficient: 2 * |bigrams(a) ∩ bigrams(b)| / (|bigrams(a)| + |bigrams(b)|)
 * Returns 0.0–1.0 similarity score.
 */
export function diceCoefficient(a: string, b: string): number {
  const aNorm = a.toLowerCase();
  const bNorm = b.toLowerCase();
  if (aNorm === bNorm) return 1.0;
  if (aNorm.length < 2 || bNorm.length < 2) return 0.0;

  const bigramsA = new Set<string>();
  for (let i = 0; i < aNorm.length - 1; i++) {
    bigramsA.add(aNorm.slice(i, i + 2));
  }

  const bigramsB = new Set<string>();
  for (let i = 0; i < bNorm.length - 1; i++) {
    bigramsB.add(bNorm.slice(i, i + 2));
  }

  let intersection = 0;
  for (const bg of bigramsA) {
    if (bigramsB.has(bg)) intersection++;
  }

  return (2 * intersection) / (bigramsA.size + bigramsB.size);
}

/**
 * Jaccard similarity on property name sets.
 * intersection(A,B) / union(A,B)
 */
export function fieldJaccard(entityA: Entity, entityB: Entity): number {
  const namesA = new Set(entityA.properties.map((p) => normalizeEntityName(p.name)));
  const namesB = new Set(entityB.properties.map((p) => normalizeEntityName(p.name)));

  if (namesA.size === 0 || namesB.size === 0) return 0;

  let intersection = 0;
  for (const n of namesA) {
    if (namesB.has(n)) intersection++;
  }

  const union = new Set([...namesA, ...namesB]).size;
  return intersection / union;
}

/**
 * Directional field overlap: what fraction of B's fields exist in A?
 * Useful for checking "does the API schema's fields exist in the DB model?"
 */
export function directionalOverlap(source: Entity, target: Entity): number {
  const sourceNames = new Set(source.properties.map((p) => normalizeEntityName(p.name)));
  const targetNames = target.properties.map((p) => normalizeEntityName(p.name));

  if (targetNames.length === 0) return 0;

  let found = 0;
  for (const n of targetNames) {
    if (sourceNames.has(n)) found++;
  }

  return found / targetNames.length;
}

export interface MatchOptions {
  /** Skip schemas classified as DTOs/pagination/path-params */
  skipDtos?: boolean;
  /** Minimum Jaccard field overlap for fuzzy (non-exact) name matches. Default: 0.15 */
  minFuzzyFieldOverlap?: number;
}

const DEFAULT_MATCH_OPTIONS: MatchOptions = {
  skipDtos: true,
  minFuzzyFieldOverlap: 0.15,
};

/**
 * Fields that appear in nearly every model and carry no matching signal.
 * Shared fuzzy-match evidence must come from fields outside this set.
 */
const UBIQUITOUS_MATCH_FIELDS = new Set([
  "id",
  "name",
  "created_at",
  "updated_at",
  "deleted_at",
]);

/** Count shared property names excluding ubiquitous fields. */
function sharedMeaningfulFieldCount(a: Entity, b: Entity): number {
  const aNames = new Set(
    a.properties
      .map((p) => normalizeEntityName(p.name))
      .filter((n) => !UBIQUITOUS_MATCH_FIELDS.has(n)),
  );
  let shared = 0;
  for (const p of b.properties) {
    const n = normalizeEntityName(p.name);
    if (!UBIQUITOUS_MATCH_FIELDS.has(n) && aNames.has(n)) shared++;
  }
  return shared;
}

/** Minimum shared non-ubiquitous fields for a Dice-based fuzzy entity match */
const MIN_FUZZY_SHARED_FIELDS = 2;

export function findMatchingEntity(
  name: string,
  targetState: LayerState,
  sourceEntity?: Entity,
  options?: MatchOptions,
): Entity | undefined {
  // When registry is active, use it for DB↔API lookups, scoped to the
  // target layer's source file so multi-spec repos don't cross-match
  if (activeRegistry) {
    if (targetState.layer === "api") {
      return activeRegistry.getApiMatch(name, targetState.sourceFile);
    }
    if (targetState.layer === "database") {
      return activeRegistry.getDbMatch(name);
    }
  }

  const opts = { ...DEFAULT_MATCH_OPTIONS, ...options };
  const normalized = normalizeEntityName(name);

  // Filter candidates — skip DTOs, pagination wrappers, path params
  const candidates = opts.skipDtos
    ? targetState.entities.filter((e) => !shouldSkipEntityMatching(e))
    : targetState.entities;

  // Stage 1: exact normalized match — high confidence, accept even with low field overlap
  const exact = candidates.find(
    (e) => normalizeEntityName(e.name) === normalized,
  );
  if (exact) return exact;

  const fuzzyCandidates = candidates.filter((e) => !isExternalProviderEntity(e));

  // Stage 1b: match against core entity name (strip DTO suffixes from target)
  for (const candidate of fuzzyCandidates) {
    const coreName = extractCoreEntityName(candidate.name);
    if (normalizeEntityName(coreName) === normalized) {
      // Core name match after stripping suffix — validate with field overlap
      if (sourceEntity && opts.minFuzzyFieldOverlap && opts.minFuzzyFieldOverlap > 0) {
        const overlap = fieldJaccard(sourceEntity, candidate);
        if (overlap < opts.minFuzzyFieldOverlap) continue;
      }
      return candidate;
    }
  }

  // Stage 2: fuzzy match via Dice coefficient (threshold 0.7)
  // Requires field overlap validation when source entity is available
  // Uses bidirectional verification to reject wrong pairings
  let bestMatch: Entity | undefined;
  let bestScore = 0;
  for (const entity of fuzzyCandidates) {
    const nameScore = diceCoefficient(normalized, normalizeEntityName(entity.name));
    if (nameScore < 0.7) continue;

    // For fuzzy matches, require minimum field overlap to prevent wrong pairings
    if (sourceEntity && opts.minFuzzyFieldOverlap && opts.minFuzzyFieldOverlap > 0) {
      const overlap = fieldJaccard(sourceEntity, entity);
      if (overlap < opts.minFuzzyFieldOverlap) continue;

      // Overlap on ubiquitous fields alone (id, name, timestamps) is coincidence,
      // not evidence — similarly-named but unrelated entities share those
      if (sharedMeaningfulFieldCount(sourceEntity, entity) < MIN_FUZZY_SHARED_FIELDS) {
        continue;
      }

      // Combined score: weight field overlap more than name similarity
      const combinedScore = 0.4 * nameScore + 0.6 * overlap;
      if (combinedScore > bestScore) {
        bestScore = combinedScore;
        bestMatch = entity;
      }
    } else {
      if (nameScore > bestScore) {
        bestScore = nameScore;
        bestMatch = entity;
      }
    }
  }

  // Bidirectional verification: check if another source entity would be a better match
  // for the found target. If the target's name is closer to a different source entity,
  // this match is likely wrong.
  if (bestMatch && sourceEntity) {
    const targetNorm = normalizeEntityName(bestMatch.name);
    // Check if any OTHER entity in the source's layer has a higher name score to this target
    // We approximate by checking: does the target name contain extra tokens beyond the source?
    // e.g., "BookingHost" matched to "Booking" — but "Host" is also a model, so BookingHost
    // is likely a composite, not a match for Booking.
    const nameScore = diceCoefficient(normalized, targetNorm);
    if (nameScore < 1.0) {
      // Not an exact match — verify field overlap is meaningful
      const overlap = fieldJaccard(sourceEntity, bestMatch);
      if (overlap < 0.1) {
        // Less than 10% field overlap on a fuzzy name match — reject
        return undefined;
      }
    }
  }

  return bestMatch;
}

export interface PropertyMatchOptions {
  /** Source property's type — fuzzy candidates with incompatible types are rejected */
  sourceType?: string;
  sourceLayer?: string;
  targetLayer?: string;
  sourceOriginalType?: string;
}

export function findMatchingProperty(
  name: string,
  entity: Entity,
  options?: PropertyMatchOptions,
): Property | undefined {
  const normalized = normalizeEntityName(name);

  // Stage 1: exact normalized match
  const exact = entity.properties.find(
    (p) => normalizeEntityName(p.name) === normalized,
  );
  if (exact) return exact;

  // Stage 2: fuzzy match via Dice coefficient (threshold 0.7).
  // A fuzzy name match with an incompatible type is a different field that
  // happens to share characters (boolean 'primary' vs string 'primaryEmail'),
  // not a rename — reject it so absence rules can fire instead.
  let bestMatch: Property | undefined;
  let bestScore = 0;
  for (const prop of entity.properties) {
    const score = diceCoefficient(normalized, normalizeEntityName(prop.name));
    if (score <= bestScore || score < 0.7) continue;

    if (options?.sourceType !== undefined) {
      const compatible =
        areTypesCompatible(
          options.sourceType,
          prop.type,
          options.sourceLayer,
          options.targetLayer,
          options.sourceOriginalType,
        ) ||
        areTypesCompatible(
          prop.type,
          options.sourceType,
          options.targetLayer,
          options.sourceLayer,
        );
      if (!compatible) continue;
    }

    bestScore = score;
    bestMatch = prop;
  }

  return bestMatch;
}
