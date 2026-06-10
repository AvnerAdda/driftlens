import type { DriftRule, DriftSignal, LayerState } from "@driftlens/types";
import { directionalOverlap, findMatchingEntity, findMatchingProperty } from "../entity-resolution.js";

const AGGREGATE_VIEW_OVERLAP_THRESHOLD = 0.5;

export const db004DeletedDbField: DriftRule = {
  id: "DB004",
  name: "Deleted DB field still in API spec",
  description:
    "API schema references a property that no longer exists in the database model",
  sourceLayers: ["api"],
  targetLayers: ["database"],
  changeType: "breaking",

  detect(source: LayerState, target: LayerState): DriftSignal[] {
    const signals: DriftSignal[] = [];

    for (const entity of source.entities) {
      if (entity.kind !== "schema") continue;
      const targetEntity = findMatchingEntity(entity.name, target, entity);
      if (!targetEntity || targetEntity.kind !== "table") continue;

      const overlap = directionalOverlap(targetEntity, entity);
      const isAggregateOrExternalView = overlap < AGGREGATE_VIEW_OVERLAP_THRESHOLD;

      for (const prop of entity.properties) {
        const targetProp = findMatchingProperty(prop.name, targetEntity, {
          sourceType: prop.type,
          sourceLayer: source.layer,
          targetLayer: target.layer,
        });
        if (!targetProp) {
          const severity = isAggregateOrExternalView ? "low" : "critical";
          const changeType = isAggregateOrExternalView ? "informational" : "breaking";
          const description = isAggregateOrExternalView
            ? `API schema '${entity.name}' includes property '${prop.name}' that is not backed by database model '${targetEntity.name}' and the overall schema looks like an aggregate or external view`
            : `API schema '${entity.name}' references property '${prop.name}' which no longer exists in database model '${targetEntity.name}'`;
          const suggestion = isAggregateOrExternalView
            ? `If '${prop.name}' is computed, aggregated, or sourced externally, consider suppressing this DB004 finding for '${entity.name}'. Otherwise, verify the API schema is matched to the correct database model.`
            : `Remove property '${prop.name}' from the API schema '${entity.name}' or re-add the field to the database model`;

          signals.push({
            id: `DB004-${entity.name}-${prop.name}`,
            ruleId: "DB004",
            layers: ["api", "database"],
            severity,
            changeType,
            confidence: 1.0,
            description,
            evidence: [
              {
                layer: "api",
                sourceFile: source.sourceFile,
                entityName: entity.name,
                detail: `Property '${prop.name}' exists in API schema with type '${prop.type}'`,
              },
              {
                layer: "database",
                sourceFile: target.sourceFile,
                entityName: targetEntity.name,
                detail: `No field '${prop.name}' found in model`,
              },
            ],
            suggestion,
          });
        }
      }
    }

    return signals;
  },
};
