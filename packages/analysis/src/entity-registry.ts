import type { Entity, LayerState } from "@driftlens/types";
import { normalizeEntityName, fieldJaccard } from "./entity-resolution.js";
import { shouldSkipEntityMatching, extractCoreEntityName, isExternalProviderEntity } from "./schema-classification.js";

/**
 * Pre-computed DB↔API entity matching registry.
 * Built once per scan from DB models outward, replacing per-rule fuzzy matching.
 */
export interface EntityRegistry {
  /**
   * Get the API entity that matches a DB model name.
   * Pass the target spec's sourceFile to scope the lookup to that spec —
   * multi-spec repos match independently per spec, so a finding's evidence
   * always cites the spec that actually contains the matched schema.
   */
  getApiMatch(dbModelName: string, targetSourceFile?: string): Entity | undefined;
  /** Get the DB entity that matches an API schema name */
  getDbMatch(apiSchemaName: string): Entity | undefined;
  /** DB models with no API representation in any spec */
  unmatchedDbModels: Array<{ name: string; sourceFile: string }>;
}

/** Known suffixes to strip when matching DB model → API schema */
const MATCH_SUFFIXES = [
  "Response", "Schema", "Output", "Dto", "DTO",
  "Result", "Data", "Info", "Detail", "Details",
  "View", "Summary", "Model", "Type",
];

/** Read-side suffixes — DTOs with these suffixes represent a model's API view */
const READ_SIDE_SUFFIXES = [
  "Response", "Output", "Schema", "Result",
  "Data", "Info", "Detail", "Details",
  "View", "Summary", "Type",
];

/** Minimum overlap required before a read-side DTO can match by stripped core name */
const READ_SIDE_DTO_MIN_OVERLAP = 0.15;

/**
 * Strip versioned API suffixes:
 * "BookingOutput_2024_08_13" → "BookingOutput", "UserV2" / "user_v2" → "User" / "user"
 */
function stripVersionSuffix(name: string): string {
  return name
    .replace(/_\d{4}_\d{2}_\d{2}$/, "")
    .replace(/(?<=[a-z0-9])_?[Vv]\d+$/, "");
}

/** Simple pluralization: "User" → "users", "Category" → "categories" */
function pluralize(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith("y") && !/[aeiou]y$/i.test(name)) {
    return lower.slice(0, -1) + "ies";
  }
  if (lower.endsWith("s") || lower.endsWith("x") || lower.endsWith("z") ||
      lower.endsWith("ch") || lower.endsWith("sh")) {
    return lower + "es";
  }
  return lower + "s";
}

/** Simple singularization: "users" → "user", "categories" → "category" */
function singularize(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith("ies") && lower.length > 3) {
    return lower.slice(0, -3) + "y";
  }
  if (lower.endsWith("ses") || lower.endsWith("xes") || lower.endsWith("zes") ||
      lower.endsWith("ches") || lower.endsWith("shes")) {
    return lower.slice(0, -2);
  }
  if (lower.endsWith("s") && !lower.endsWith("ss")) {
    return lower.slice(0, -1);
  }
  return lower;
}

interface MatchCandidate {
  entity: Entity;
  tier: number;
  score: number;
}

function isRequestOnlyApiSchema(entity: Entity): boolean {
  const usage = entity.metadata?.openapiUsage;
  if (!Array.isArray(usage)) return false;
  return usage.includes("request") && !usage.includes("response");
}

/**
 * Try to match a DB model to an API entity using tiered lookup.
 * Returns the best candidate or undefined.
 */
function findBestApiMatch(
  dbEntity: Entity,
  apiEntities: Entity[],
  claimedApiNames: Set<string>,
): MatchCandidate | undefined {
  const dbNorm = normalizeEntityName(dbEntity.name);
  const dbPlural = pluralize(dbEntity.name);

  // Filter to schema entities that haven't been claimed
  const candidates = apiEntities.filter(
    (e) => e.kind === "schema" && !claimedApiNames.has(e.name) && !isRequestOnlyApiSchema(e),
  );

  // Tier 1: Exact name match (case-insensitive, normalized)
  for (const api of candidates) {
    if (normalizeEntityName(api.name) === dbNorm) {
      return { entity: api, tier: 1, score: 1.0 };
    }
  }

  // Tier 2: Known affix patterns — strip versioned suffixes ("_2024_08_13")
  // and DTO/read-side suffixes from the API name, compare the remaining core
  for (const api of candidates) {
    if (isExternalProviderEntity(api)) continue;

    const baseName = stripVersionSuffix(api.name);
    const isVersioned = baseName !== api.name;

    // Versioned exact core: "DestinationCalendar_2024_06_14" → "DestinationCalendar"
    if (isVersioned && normalizeEntityName(baseName) === dbNorm) {
      const overlap = fieldJaccard(dbEntity, api);
      if (overlap >= READ_SIDE_DTO_MIN_OVERLAP) {
        return { entity: api, tier: 2, score: 0.9 };
      }
    }

    // Skip DTOs — but allow read-side types (Response/Output/Schema) through
    if (shouldSkipEntityMatching(api)) {
      // Only match if the DTO has a read-side suffix (UserResponse, ProfileOutput)
      // Never match write-side DTOs (CreateUserInput, UpdateBookingBody)
      // Strip trailing Dto/DTO first so "UserResponseDto" → "UserResponse" is recognized
      const nameForSuffixCheck = baseName.replace(/Dto$|DTO$/, "");
      const isReadSide = READ_SIDE_SUFFIXES.some((s) => nameForSuffixCheck.endsWith(s));
      if (isReadSide) {
        // Use the stripped name for core extraction so "BookingOutput_2024_08_13" → "BookingOutput" → "Booking"
        const coreName = extractCoreEntityName(nameForSuffixCheck);
        if (normalizeEntityName(coreName) === dbNorm) {
          const overlap = fieldJaccard(dbEntity, api);
          if (overlap < READ_SIDE_DTO_MIN_OVERLAP) {
            continue;
          }
          return { entity: api, tier: 2, score: 0.9 };
        }
      }
      continue;
    }

    // Try stripping common suffixes
    for (const suffix of MATCH_SUFFIXES) {
      if (baseName.endsWith(suffix) && baseName.length > suffix.length) {
        const core = baseName.slice(0, -suffix.length);
        if (normalizeEntityName(core) === dbNorm) {
          return { entity: api, tier: 2, score: 0.9 };
        }
      }
    }

    // Try "WithX" pattern: "UserWithPosts" → "User"
    const withIdx = baseName.indexOf("With");
    if (withIdx > 0) {
      const core = baseName.slice(0, withIdx);
      if (normalizeEntityName(core) === dbNorm) {
        return { entity: api, tier: 2, score: 0.85 };
      }
    }
  }

  // Tier 3: Pluralization/case normalization
  for (const api of candidates) {
    if (isExternalProviderEntity(api)) continue;

    const apiNorm = normalizeEntityName(api.name);
    // DB "User" → API "users"
    if (apiNorm === dbPlural) {
      return { entity: api, tier: 3, score: 0.8 };
    }
    // DB "User" → API "user_profile" (singularize API name, check prefix)
    const apiSingular = singularize(api.name);
    if (apiSingular === dbNorm) {
      return { entity: api, tier: 3, score: 0.8 };
    }
  }

  // Tier 4: Field overlap fallback (>50% Jaccard, minimum 4 shared fields)
  // Exclude ubiquitous fields that appear in nearly every model and provide no matching signal
  const UBIQUITOUS_FIELDS = new Set(["id", "created_at", "updated_at", "deleted_at"]);
  let bestOverlap: MatchCandidate | undefined;
  let bestScore = 0.5; // minimum threshold
  for (const api of candidates) {
    if (isExternalProviderEntity(api)) continue;
    if (shouldSkipEntityMatching(api)) continue;
    if (api.properties.length < 3) continue; // skip trivial schemas
    if (dbEntity.properties.length < 3) continue;

    const jaccard = fieldJaccard(dbEntity, api);
    if (jaccard <= bestScore) continue;

    // Require at least 4 shared non-ubiquitous fields to avoid coincidental overlaps
    const dbNames = new Set(
      dbEntity.properties
        .map((p) => normalizeEntityName(p.name))
        .filter((n) => !UBIQUITOUS_FIELDS.has(n)),
    );
    const apiNames = api.properties
      .map((p) => normalizeEntityName(p.name))
      .filter((n) => !UBIQUITOUS_FIELDS.has(n));
    const shared = apiNames.filter((n) => dbNames.has(n)).length;
    if (shared < 4) continue;

    bestScore = jaccard;
    bestOverlap = { entity: api, tier: 4, score: jaccard };
  }

  return bestOverlap;
}

/**
 * Build an entity registry from DB and API layers.
 * Matching runs independently per API spec — a DB model can match a different
 * schema in each spec (e.g. v2 and v3 both define `contact`), and a lookup
 * scoped to one spec never returns an entity that lives in another.
 */
export function buildEntityRegistry(
  dbLayers: LayerState[],
  apiLayers: LayerState[],
): EntityRegistry {
  // Per-spec forward maps: spec sourceFile → (normalized DB model name → API entity)
  const perSpecDbToApi = new Map<string, Map<string, Entity>>();
  // Reverse: normalized API schema name → DB entity (same name across specs = same logical entity)
  const apiToDb = new Map<string, Entity>();
  // DB models matched in at least one spec
  const matchedAnywhere = new Set<string>();

  // Collect all DB models, sorted by property count (more fields = higher priority)
  const dbModels: Array<{ entity: Entity; sourceFile: string }> = [];
  for (const layer of dbLayers) {
    for (const entity of layer.entities) {
      if (entity.kind === "table") {
        dbModels.push({ entity, sourceFile: layer.sourceFile });
      }
    }
  }
  dbModels.sort((a, b) => b.entity.properties.length - a.entity.properties.length);

  // Match DB models against each spec independently
  for (const apiLayer of apiLayers) {
    const claimedApiNames = new Set<string>();
    const specMap = new Map<string, Entity>();
    perSpecDbToApi.set(apiLayer.sourceFile, specMap);

    for (const { entity: dbEntity } of dbModels) {
      const match = findBestApiMatch(dbEntity, apiLayer.entities, claimedApiNames);
      if (!match) continue;
      const dbNorm = normalizeEntityName(dbEntity.name);
      specMap.set(dbNorm, match.entity);
      apiToDb.set(normalizeEntityName(match.entity.name), dbEntity);
      claimedApiNames.add(match.entity.name);
      matchedAnywhere.add(dbNorm);
    }
  }

  const unmatched = dbModels
    .filter(({ entity }) => !matchedAnywhere.has(normalizeEntityName(entity.name)))
    .map(({ entity, sourceFile }) => ({ name: entity.name, sourceFile }));

  return {
    getApiMatch(dbModelName: string, targetSourceFile?: string): Entity | undefined {
      const dbNorm = normalizeEntityName(dbModelName);
      if (targetSourceFile !== undefined) {
        return perSpecDbToApi.get(targetSourceFile)?.get(dbNorm);
      }
      for (const specMap of perSpecDbToApi.values()) {
        const match = specMap.get(dbNorm);
        if (match) return match;
      }
      return undefined;
    },
    getDbMatch(apiSchemaName: string): Entity | undefined {
      return apiToDb.get(normalizeEntityName(apiSchemaName));
    },
    unmatchedDbModels: unmatched,
  };
}
