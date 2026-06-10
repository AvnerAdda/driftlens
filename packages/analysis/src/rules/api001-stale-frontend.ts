import type { DriftRule, DriftSignal, LayerState } from "@driftlens/types";
import { findMatchingEntity, findMatchingProperty } from "../entity-resolution.js";

export const api001StaleFrontend: DriftRule = {
  id: "API001",
  name: "Stale frontend interface",
  description:
    "API schema defines fields not present in the consuming frontend interface",
  sourceLayers: ["api"],
  targetLayers: ["frontend"],
  changeType: "potentially_breaking",

  detect(source: LayerState, target: LayerState): DriftSignal[] {
    const signals: DriftSignal[] = [];

    for (const entity of source.entities) {
      if (entity.kind !== "schema") continue;
      const targetEntity = findMatchingEntity(entity.name, target, entity);
      if (!targetEntity || (targetEntity.kind !== "interface" && targetEntity.kind !== "type")) continue;

      for (const prop of entity.properties) {
        const targetProp = findMatchingProperty(prop.name, targetEntity, {
          sourceType: prop.type,
          sourceLayer: source.layer,
          targetLayer: target.layer,
        });
        if (!targetProp) {
          signals.push({
            id: `API001-${entity.name}-${prop.name}`,
            ruleId: "API001",
            layers: ["api", "frontend"],
            severity: "medium",
            changeType: "potentially_breaking",
            confidence: 1.0,
            description: `API schema '${entity.name}' defines property '${prop.name}' not present in frontend interface '${targetEntity.name}'`,
            evidence: [
              {
                layer: "api",
                sourceFile: source.sourceFile,
                entityName: entity.name,
                detail: `Property '${prop.name}' exists with type '${prop.type}'`,
              },
              {
                layer: "frontend",
                sourceFile: target.sourceFile,
                entityName: targetEntity.name,
                detail: `No property '${prop.name}' found in interface`,
              },
            ],
            suggestion: `Add property '${prop.name}' to the frontend interface '${targetEntity.name}' to consume the API data`,
          });
        }
      }
    }

    return signals;
  },
};
