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

function normalizedNameTokens(name: string): string[] {
  return normalizeEntityName(name).split("_").filter(Boolean);
}

function isOrderedSubsequence(shorter: string[], longer: string[]): boolean {
  if (shorter.length === 0 || shorter.length > longer.length) return false;
  let shorterIndex = 0;
  for (const token of longer) {
    if (token === shorter[shorterIndex]) shorterIndex++;
    if (shorterIndex === shorter.length) return true;
  }
  return false;
}

function isQualifierOnlyPropertyMatch(sourceName: string, targetName: string): boolean {
  const sourceTokens = normalizedNameTokens(sourceName);
  const targetTokens = normalizedNameTokens(targetName);
  if (sourceTokens.length === targetTokens.length) return false;

  const shorter = sourceTokens.length < targetTokens.length ? sourceTokens : targetTokens;
  const longer = sourceTokens.length < targetTokens.length ? targetTokens : sourceTokens;
  return isOrderedSubsequence(shorter, longer);
}

function singularizeToken(token: string): string {
  if (token.endsWith("ies") && token.length > 3) return `${token.slice(0, -3)}y`;
  if (token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);
  return token;
}

function arePropertyTokensSimilar(a: string, b: string): boolean {
  if (a === b) return true;
  return singularizeToken(a) === singularizeToken(b);
}

function similarPropertyTokenCount(sourceName: string, targetName: string): number {
  const sourceTokens = normalizedNameTokens(sourceName);
  const targetTokens = normalizedNameTokens(targetName);
  const matchedTargets = new Set<number>();
  let matches = 0;

  for (const sourceToken of sourceTokens) {
    const targetIndex = targetTokens.findIndex(
      (targetToken, index) => !matchedTargets.has(index) && arePropertyTokensSimilar(sourceToken, targetToken),
    );
    if (targetIndex === -1) continue;
    matchedTargets.add(targetIndex);
    matches++;
  }

  return matches;
}

function hasEnoughTokenEvidenceForFuzzyProperty(sourceName: string, targetName: string): boolean {
  const sourceTokens = normalizedNameTokens(sourceName);
  const targetTokens = normalizedNameTokens(targetName);
  if (sourceTokens.length <= 1 && targetTokens.length <= 1) return true;
  return similarPropertyTokenCount(sourceName, targetName) >= 2;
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

function isWriteZodSchema(entity: Entity, targetState: LayerState): boolean {
  return targetState.layer === "frontend"
    && targetState.format === "zod"
    && entity.metadata?.zodSchemaUsage === "write";
}

function shouldSkipTargetEntityMatching(entity: Entity, targetState: LayerState): boolean {
  if (shouldSkipEntityMatching(entity)) return true;
  return isWriteZodSchema(entity, targetState);
}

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

  // Filter candidates — skip API DTO wrappers and write/action Zod schemas.
  const candidates = opts.skipDtos
    ? targetState.entities.filter((e) => !shouldSkipTargetEntityMatching(e, targetState))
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

    if (isQualifierOnlyPropertyMatch(name, prop.name)) continue;
    if (!hasEnoughTokenEvidenceForFuzzyProperty(name, prop.name)) continue;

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
