import type { Entity, LayerState, Property } from "@driftlens/types";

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

export function findMatchingEntity(
  name: string,
  targetState: LayerState,
): Entity | undefined {
  const normalized = normalizeEntityName(name);

  // Stage 1: exact normalized match
  const exact = targetState.entities.find(
    (e) => normalizeEntityName(e.name) === normalized,
  );
  if (exact) return exact;

  // Stage 2: fuzzy match via Dice coefficient (threshold 0.7)
  let bestMatch: Entity | undefined;
  let bestScore = 0;
  for (const entity of targetState.entities) {
    const score = diceCoefficient(normalized, normalizeEntityName(entity.name));
    if (score > bestScore && score >= 0.7) {
      bestScore = score;
      bestMatch = entity;
    }
  }

  return bestMatch;
}

export function findMatchingProperty(
  name: string,
  entity: Entity,
): Property | undefined {
  const normalized = normalizeEntityName(name);

  // Stage 1: exact normalized match
  const exact = entity.properties.find(
    (p) => normalizeEntityName(p.name) === normalized,
  );
  if (exact) return exact;

  // Stage 2: fuzzy match via Dice coefficient (threshold 0.7)
  let bestMatch: Property | undefined;
  let bestScore = 0;
  for (const prop of entity.properties) {
    const score = diceCoefficient(normalized, normalizeEntityName(prop.name));
    if (score > bestScore && score >= 0.7) {
      bestScore = score;
      bestMatch = prop;
    }
  }

  return bestMatch;
}
