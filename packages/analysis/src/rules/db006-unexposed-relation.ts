import type { DriftRule, DriftSignal, LayerState } from "@driftlens/types";
import { findMatchingEntity, findMatchingProperty } from "../entity-resolution.js";

/**
 * Check if the relation appears as a nested object in the API schema.
 * e.g., relation scalar "authorId" → check if "author" exists in the API schema.
 */
function hasNestedRelation(
  relationScalar: { name: string; metadata: Record<string, unknown> },
  targetEntity: { properties: Array<{ name: string }> },
): boolean {
  const relationName = typeof relationScalar.metadata.relationName === "string"
    ? relationScalar.metadata.relationName
    : relationScalar.name.endsWith("Id")
      ? relationScalar.name.slice(0, -2)
      : undefined;
  if (!relationName) return false;

  return targetEntity.properties.some(
    (p) => p.name.toLowerCase() === relationName.toLowerCase(),
  );
}

export const db006UnexposedRelation: DriftRule = {
  id: "DB006",
  name: "Relation scalar not exposed in API",
  description:
    "Database relation scalar field is not exposed in the corresponding API schema",
  sourceLayers: ["database"],
  targetLayers: ["api"],
  changeType: "informational",

  detect(source: LayerState, target: LayerState): DriftSignal[] {
    const signals: DriftSignal[] = [];

    for (const entity of source.entities) {
      if (entity.kind !== "table") continue;
      const targetEntity = findMatchingEntity(entity.name, target, entity);
      if (!targetEntity || targetEntity.kind !== "schema") continue;

      for (const prop of entity.properties) {
        // Only check scalar fields that Prisma relation metadata points at.
        // Plain identifier columns (asyncJobId, externalCalendarId) may not be FKs.
        if (prop.metadata.isRelation) continue;
        if (prop.metadata.isRelationScalar !== true) continue;

        // Skip if the FK field is directly exposed
        const targetProp = findMatchingProperty(prop.name, targetEntity, {
          sourceType: prop.type,
          sourceLayer: source.layer,
          targetLayer: target.layer,
          sourceOriginalType: prop.metadata.originalType as string | undefined,
        });
        if (targetProp) continue;

        // Suppress if the API has a nested object for the relation instead
        // e.g., "authorId" → "author" exists in API = intentional design
        if (hasNestedRelation(prop, targetEntity)) continue;

        signals.push({
          id: `DB006-${entity.name}-${prop.name}`,
          ruleId: "DB006",
          layers: ["database", "api"],
          severity: "low",
          changeType: "informational",
          confidence: 1.0,
          description: `Relation scalar '${prop.name}' in model '${entity.name}' is not exposed in API schema '${targetEntity.name}'`,
          evidence: [
            {
              layer: "database",
              sourceFile: source.sourceFile,
              entityName: entity.name,
              detail: `Relation scalar field '${prop.name}' exists in model`,
            },
            {
              layer: "api",
              sourceFile: target.sourceFile,
              entityName: targetEntity.name,
              detail: `No property '${prop.name}' found in API schema`,
            },
          ],
          suggestion: `Consider exposing '${prop.name}' in the API schema '${targetEntity.name}', or this may be intentional if the API uses nested objects instead`,
        });
      }
    }

    return signals;
  },
};
