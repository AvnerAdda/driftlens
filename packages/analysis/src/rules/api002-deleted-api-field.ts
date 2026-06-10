import type { DriftRule, DriftSignal, LayerState } from "@driftlens/types";
import { findMatchingEntity, findMatchingProperty } from "../entity-resolution.js";

export const api002DeletedApiField: DriftRule = {
  id: "API002",
  name: "Deleted API field still in frontend",
  description:
    "Frontend interface references a property that no longer exists in the API schema",
  sourceLayers: ["frontend"],
  targetLayers: ["api"],
  changeType: "breaking",

  detect(source: LayerState, target: LayerState): DriftSignal[] {
    const signals: DriftSignal[] = [];

    for (const entity of source.entities) {
      if (entity.kind !== "interface" && entity.kind !== "type") continue;
      const targetEntity = findMatchingEntity(entity.name, target, entity);
      if (!targetEntity || targetEntity.kind !== "schema") continue;

      for (const prop of entity.properties) {
        const targetProp = findMatchingProperty(prop.name, targetEntity, {
          sourceType: prop.type,
          sourceLayer: source.layer,
          targetLayer: target.layer,
        });
        if (!targetProp) {
          signals.push({
            id: `API002-${entity.name}-${prop.name}`,
            ruleId: "API002",
            layers: ["frontend", "api"],
            severity: "high",
            changeType: "breaking",
            confidence: 1.0,
            description: `Frontend interface '${entity.name}' references property '${prop.name}' which no longer exists in API schema '${targetEntity.name}'`,
            evidence: [
              {
                layer: "frontend",
                sourceFile: source.sourceFile,
                entityName: entity.name,
                detail: `Property '${prop.name}' exists with type '${prop.type}'`,
              },
              {
                layer: "api",
                sourceFile: target.sourceFile,
                entityName: targetEntity.name,
                detail: `No property '${prop.name}' found in schema`,
              },
            ],
            suggestion: `Remove property '${prop.name}' from the frontend interface '${entity.name}' or re-add it to the API schema`,
          });
        }
      }
    }

    return signals;
  },
};
