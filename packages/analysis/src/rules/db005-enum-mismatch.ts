import type { DriftRule, DriftSignal, LayerState } from "@driftlens/types";
import { findMatchingEntity } from "../entity-resolution.js";

export const db005EnumMismatch: DriftRule = {
  id: "DB005",
  name: "Enum value mismatch",
  description:
    "Enum values differ between layers (database, API, or frontend)",
  sourceLayers: ["database"],
  targetLayers: ["frontend"],
  changeType: "potentially_breaking",

  detect(source: LayerState, target: LayerState): DriftSignal[] {
    const signals: DriftSignal[] = [];

    for (const entity of source.entities) {
      if (entity.kind !== "enum") continue;
      const targetEntity = findMatchingEntity(entity.name, target, entity);
      if (!targetEntity || targetEntity.kind !== "enum") continue;

      const sourceValues = new Set(entity.properties.map((p) => p.name));
      const targetValues = new Set(targetEntity.properties.map((p) => p.name));

      // Values in source (DB) not in target (frontend)
      for (const value of sourceValues) {
        if (!targetValues.has(value)) {
          signals.push({
            id: `DB005-${entity.name}-${value}-missing-in-target`,
            ruleId: "DB005",
            layers: ["database", "frontend"],
            severity: "medium",
            changeType: "potentially_breaking",
            confidence: 1.0,
            description: `Enum value '${value}' exists in database enum '${entity.name}' but is missing from frontend enum '${targetEntity.name}'`,
            evidence: [
              {
                layer: "database",
                sourceFile: source.sourceFile,
                entityName: entity.name,
                detail: `Enum value '${value}' is defined`,
              },
              {
                layer: "frontend",
                sourceFile: target.sourceFile,
                entityName: targetEntity.name,
                detail: `Enum value '${value}' is not defined`,
              },
            ],
            suggestion: `Add enum value '${value}' to the frontend enum '${targetEntity.name}'`,
          });
        }
      }

      // Values in target (frontend) not in source (DB)
      for (const value of targetValues) {
        if (!sourceValues.has(value)) {
          signals.push({
            id: `DB005-${entity.name}-${value}-missing-in-source`,
            ruleId: "DB005",
            layers: ["database", "frontend"],
            severity: "medium",
            changeType: "potentially_breaking",
            confidence: 1.0,
            description: `Enum value '${value}' exists in frontend enum '${targetEntity.name}' but is missing from database enum '${entity.name}'`,
            evidence: [
              {
                layer: "frontend",
                sourceFile: target.sourceFile,
                entityName: targetEntity.name,
                detail: `Enum value '${value}' is defined`,
              },
              {
                layer: "database",
                sourceFile: source.sourceFile,
                entityName: entity.name,
                detail: `Enum value '${value}' is not defined`,
              },
            ],
            suggestion: `Add enum value '${value}' to the database enum '${entity.name}' or remove it from the frontend`,
          });
        }
      }
    }

    return signals;
  },
};
