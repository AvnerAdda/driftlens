import type { DriftRule, DriftSignal, LayerState } from "@driftlens/types";
import { findMatchingEntity, findMatchingProperty } from "../entity-resolution.js";

export const db002NullableMismatch: DriftRule = {
  id: "DB002",
  name: "Required/nullable mismatch",
  description:
    "Database field required/optional status does not match the API or frontend schema",
  sourceLayers: ["database"],
  targetLayers: ["api", "frontend"],
  changeType: "breaking",

  detect(source: LayerState, target: LayerState): DriftSignal[] {
    const signals: DriftSignal[] = [];

    for (const entity of source.entities) {
      if (entity.kind !== "table") continue;
      const targetEntity = findMatchingEntity(entity.name, target, entity);
      if (!targetEntity || !["schema", "interface", "type"].includes(targetEntity.kind)) continue;

      for (const prop of entity.properties) {
        if (prop.metadata.isRelation) continue;

        const targetProp = findMatchingProperty(prop.name, targetEntity, {
          sourceType: prop.type,
          sourceLayer: source.layer,
          targetLayer: target.layer,
          sourceOriginalType: prop.metadata.originalType as string | undefined,
        });
        if (!targetProp) continue;

        // `required` in OpenAPI only guarantees key presence; a property marked
        // nullable (3.0 `nullable: true`, 3.1 null unions) may still be null, which
        // is what a Prisma optional column produces. Only required AND non-nullable
        // guarantees a non-null value.
        const targetNonNull =
          targetProp.required && targetProp.metadata.nullable !== true;
        const targetStatus = targetProp.required
          ? targetNonNull
            ? "required"
            : "nullable"
          : "optional";

        if (prop.required !== targetNonNull) {
          signals.push({
            id: `DB002-${entity.name}-${prop.name}`,
            ruleId: "DB002",
            layers: ["database", target.layer],
            severity: "high",
            changeType: "breaking",
            confidence: 1.0,
            description: `Nullable mismatch: '${prop.name}' in '${entity.name}' is ${prop.required ? "required" : "optional"} in database but ${targetStatus} in ${target.layer}`,
            evidence: [
              {
                layer: "database",
                sourceFile: source.sourceFile,
                entityName: entity.name,
                detail: `Field '${prop.name}' is ${prop.required ? "required" : "optional"}`,
              },
              {
                layer: target.layer,
                sourceFile: target.sourceFile,
                entityName: targetEntity.name,
                detail: `Property '${targetProp.name}' is ${targetStatus}`,
              },
            ],
            suggestion: `Align the required/optional status of '${prop.name}' between the database and ${target.layer} schemas`,
          });
        }
      }
    }

    return signals;
  },
};
