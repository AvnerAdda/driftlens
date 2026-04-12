import type { DriftRule, DriftSignal, LayerState } from "@driftlens/types";
import { findMatchingEntity, findMatchingProperty } from "../entity-resolution.js";

export const db002NullableMismatch: DriftRule = {
  id: "DB002",
  name: "Required/nullable mismatch",
  description:
    "Database field required/optional status does not match the API schema",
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

        if (prop.required !== targetProp.required) {
          signals.push({
            id: `DB002-${entity.name}-${prop.name}`,
            ruleId: "DB002",
            layers: ["database", "api"],
            severity: "high",
            changeType: "breaking",
            confidence: 1.0,
            description: `Nullable mismatch: '${prop.name}' in '${entity.name}' is ${prop.required ? "required" : "optional"} in database but ${targetProp.required ? "required" : "optional"} in API`,
            evidence: [
              {
                layer: "database",
                sourceFile: source.sourceFile,
                entityName: entity.name,
                detail: `Field '${prop.name}' is ${prop.required ? "required" : "optional"}`,
              },
              {
                layer: "api",
                sourceFile: target.sourceFile,
                entityName: targetEntity.name,
                detail: `Property '${targetProp.name}' is ${targetProp.required ? "required" : "optional"}`,
              },
            ],
            suggestion: `Align the required/optional status of '${prop.name}' between the database and API schemas`,
          });
        }
      }
    }

    return signals;
  },
};
