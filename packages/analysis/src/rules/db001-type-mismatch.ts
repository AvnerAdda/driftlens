import type { DriftRule, DriftSignal, LayerState } from "@driftlens/types";
import { findMatchingEntity, findMatchingProperty } from "../entity-resolution.js";
import { areTypesCompatible } from "../type-mapping.js";

export const db001TypeMismatch: DriftRule = {
  id: "DB001",
  name: "Type mismatch",
  description:
    "Database field type does not match the corresponding API schema property type",
  sourceLayers: ["database"],
  targetLayers: ["api"],
  changeType: "breaking",

  detect(source: LayerState, target: LayerState): DriftSignal[] {
    const signals: DriftSignal[] = [];

    for (const entity of source.entities) {
      if (entity.kind !== "table") continue;
      const targetEntity = findMatchingEntity(entity.name, target);
      if (!targetEntity || targetEntity.kind !== "schema") continue;

      for (const prop of entity.properties) {
        if (prop.metadata.isRelation) continue;

        const targetProp = findMatchingProperty(prop.name, targetEntity);
        if (!targetProp) continue;

        if (!areTypesCompatible(prop.type, targetProp.type)) {
          signals.push({
            id: `DB001-${entity.name}-${prop.name}`,
            ruleId: "DB001",
            layers: ["database", "api"],
            severity: "high",
            changeType: "breaking",
            confidence: 1.0,
            description: `Type mismatch: Prisma field '${prop.name}' in model '${entity.name}' is '${prop.metadata.originalType}' but OpenAPI schema has '${targetProp.type}'`,
            evidence: [
              {
                layer: "database",
                sourceFile: source.sourceFile,
                entityName: entity.name,
                detail: `Field '${prop.name}' has type '${prop.metadata.originalType}'`,
              },
              {
                layer: "api",
                sourceFile: target.sourceFile,
                entityName: targetEntity.name,
                detail: `Property '${targetProp.name}' has type '${targetProp.type}'`,
              },
            ],
            suggestion: `Update the OpenAPI schema property '${targetProp.name}' in '${targetEntity.name}' to match the database type`,
          });
        }
      }
    }

    return signals;
  },
};
