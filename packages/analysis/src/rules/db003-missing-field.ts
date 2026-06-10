import type { DriftRule, DriftSignal, LayerState } from "@driftlens/types";
import { findMatchingEntity, findMatchingProperty } from "../entity-resolution.js";
import { isSecurityField, isInfrastructureField } from "../schema-classification.js";

export const db003MissingField: DriftRule = {
  id: "DB003",
  name: "Missing field from DB to API",
  description:
    "Database model field has no corresponding property in the API schema",
  sourceLayers: ["database"],
  targetLayers: ["api"],
  changeType: "potentially_breaking",

  detect(source: LayerState, target: LayerState): DriftSignal[] {
    const signals: DriftSignal[] = [];

    for (const entity of source.entities) {
      if (entity.kind !== "table") continue;
      const targetEntity = findMatchingEntity(entity.name, target, entity);
      if (!targetEntity || targetEntity.kind !== "schema") continue;

      for (const prop of entity.properties) {
        // Skip relation fields — they're Prisma-internal and don't map to API
        if (prop.metadata.isRelation) continue;

        // Skip security-sensitive fields — intentionally excluded from APIs
        if (isSecurityField(prop.name)) continue;

        // Skip infrastructure/audit fields — commonly omitted from responses
        if (isInfrastructureField(prop.name)) continue;

        const targetProp = findMatchingProperty(prop.name, targetEntity, {
          sourceType: prop.type,
          sourceLayer: source.layer,
          targetLayer: target.layer,
          sourceOriginalType: prop.metadata.originalType as string | undefined,
        });
        if (!targetProp) {
          signals.push({
            id: `DB003-${entity.name}-${prop.name}`,
            ruleId: "DB003",
            layers: ["database", "api"],
            severity: "medium",
            changeType: "potentially_breaking",
            confidence: 1.0,
            description: `Field '${prop.name}' in Prisma model '${entity.name}' has no corresponding property in OpenAPI schema '${targetEntity.name}'`,
            evidence: [
              {
                layer: "database",
                sourceFile: source.sourceFile,
                entityName: entity.name,
                detail: `Field '${prop.name}' exists with type '${prop.metadata.originalType ?? prop.type}'`,
              },
              {
                layer: "api",
                sourceFile: target.sourceFile,
                entityName: targetEntity.name,
                detail: `No property '${prop.name}' found in schema`,
              },
            ],
            suggestion: `Add property '${prop.name}' to the OpenAPI schema '${targetEntity.name}' or mark it as intentionally excluded`,
          });
        }
      }
    }

    return signals;
  },
};
