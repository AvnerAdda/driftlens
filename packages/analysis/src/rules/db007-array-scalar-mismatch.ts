import type { DriftRule, DriftSignal, LayerState, Property } from "@driftlens/types";
import { findMatchingEntity, findMatchingProperty } from "../entity-resolution.js";

function isPrismaJsonField(prop: Property): boolean {
  const originalType = prop.metadata.originalType;
  return originalType === "Json" || originalType === "json";
}

export const db007ArrayScalarMismatch: DriftRule = {
  id: "DB007",
  name: "Array/scalar mismatch",
  description:
    "Database array field does not match the array/scalar status of the corresponding API or frontend property",
  sourceLayers: ["database"],
  targetLayers: ["api", "frontend"],
  changeType: "breaking",

  detect(source: LayerState, target: LayerState): DriftSignal[] {
    const signals: DriftSignal[] = [];
    const targetLayerName = target.layer;

    for (const entity of source.entities) {
      if (entity.kind !== "table") continue;
      const targetEntity = findMatchingEntity(entity.name, target, entity);
      if (!targetEntity) continue;

      for (const prop of entity.properties) {
        if (prop.metadata.isRelation) continue;
        if (isPrismaJsonField(prop)) continue;

        const targetProp = findMatchingProperty(prop.name, targetEntity, {
          sourceType: prop.type,
          sourceLayer: source.layer,
          targetLayer: target.layer,
          sourceOriginalType: prop.metadata.originalType as string | undefined,
        });
        if (!targetProp) continue;

        const sourceIsArray = prop.metadata.isArray === true;
        const targetIsArray = targetProp.metadata.isArray === true;

        if (sourceIsArray !== targetIsArray) {
          signals.push({
            id: `DB007-${entity.name}-${prop.name}`,
            ruleId: "DB007",
            layers: ["database", targetLayerName],
            severity: "high",
            changeType: "breaking",
            confidence: 1.0,
            description: `Array/scalar mismatch: field '${prop.name}' in model '${entity.name}' is ${sourceIsArray ? "an array" : "a scalar"} in database but ${targetIsArray ? "an array" : "a scalar"} in ${targetLayerName}`,
            evidence: [
              {
                layer: "database",
                sourceFile: source.sourceFile,
                entityName: entity.name,
                detail: `Field '${prop.name}' is ${sourceIsArray ? "an array" : "a scalar"} (type: ${prop.metadata.originalType})`,
              },
              {
                layer: targetLayerName,
                sourceFile: target.sourceFile,
                entityName: targetEntity.name,
                detail: `Property '${targetProp.name}' is ${targetIsArray ? "an array" : "a scalar"} (type: ${targetProp.type})`,
              },
            ],
            suggestion: `Update the ${targetLayerName} property '${targetProp.name}' in '${targetEntity.name}' to ${sourceIsArray ? "an array type" : "a scalar type"} to match the database schema`,
          });
        }
      }
    }

    return signals;
  },
};
