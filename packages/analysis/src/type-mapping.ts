/** Maps normalized Prisma types to compatible OpenAPI types */
const PRISMA_TO_OPENAPI: Record<string, string[]> = {
  string: ["string"],
  integer: ["integer", "number"],
  bigint: ["integer", "number", "string"],
  number: ["number"],
  boolean: ["boolean"],
  object: ["object"],
};

/** Maps OpenAPI types to compatible TypeScript types */
const OPENAPI_TO_TS: Record<string, string[]> = {
  string: ["string"],
  integer: ["number"],
  number: ["number"],
  boolean: ["boolean"],
  object: ["object"],
  array: ["object"],
};

/** Maps normalized Prisma types to compatible TypeScript types */
const PRISMA_TO_TS: Record<string, string[]> = {
  string: ["string"],
  integer: ["number"],
  bigint: ["number", "bigint"],
  number: ["number"],
  boolean: ["boolean"],
  object: ["object"],
};

type LayerPair = `${string}->${string}`;

const TYPE_MAPS: Record<LayerPair, Record<string, string[]>> = {
  "database->api": PRISMA_TO_OPENAPI,
  "database->frontend": PRISMA_TO_TS,
  "api->frontend": OPENAPI_TO_TS,
};

/** Wildcard/schemaless types that are compatible with any type */
const WILDCARD_TYPES = new Set(["object", "any", "unknown"]);

export function areTypesCompatible(
  sourceType: string,
  targetType: string,
  sourceLayer?: string,
  targetLayer?: string,
  sourceOriginalType?: string,
): boolean {
  // Pattern 5: Json/schemaless types are universal wildcards
  if (sourceOriginalType === "Json" || sourceOriginalType === "json") return true;
  if (WILDCARD_TYPES.has(sourceType) || WILDCARD_TYPES.has(targetType)) return true;

  // Determine the mapping to use
  const pairKey = sourceLayer && targetLayer ? `${sourceLayer}->${targetLayer}` as LayerPair : undefined;
  const mapping = pairKey ? TYPE_MAPS[pairKey] : PRISMA_TO_OPENAPI;

  if (mapping) {
    const compatible = mapping[sourceType];
    if (compatible) {
      return compatible.includes(targetType);
    }
  } else {
    // No specific mapping — try all maps for a match
    const compatible = PRISMA_TO_OPENAPI[sourceType];
    if (compatible) {
      return compatible.includes(targetType);
    }
  }

  // Unknown type — check exact match (e.g., custom enum names)
  return sourceType.toLowerCase() === targetType.toLowerCase();
}
