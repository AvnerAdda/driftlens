import type { DriftRule, DriftSignal, LayerState } from "@driftlens/types";
import { findMatchingEntity, findMatchingProperty } from "../entity-resolution.js";

export const zod001NullishNullable: DriftRule = {
  id: "ZOD001",
  name: "Zod nullish vs Prisma nullable",
  description:
    "Zod .nullish() produces T | null | undefined, but Prisma nullable fields return only T | null (never undefined). Use .nullable() for read schemas.",
  sourceLayers: ["database"],
  targetLayers: ["frontend"],
  changeType: "potentially_breaking",

  detect(source: LayerState, target: LayerState): DriftSignal[] {
    // Only fires when target is a Zod layer
    if (target.format !== "zod") return [];

    const signals: DriftSignal[] = [];

    for (const entity of source.entities) {
      if (entity.kind !== "table") continue;
      const targetEntity = findMatchingEntity(entity.name, target, entity);
      if (!targetEntity || targetEntity.kind !== "schema") continue;

      for (const prop of entity.properties) {
        if (prop.metadata.isRelation) continue;
        // Only check nullable Prisma fields
        if (prop.required) continue;

        const targetProp = findMatchingProperty(prop.name, targetEntity);
        if (!targetProp) continue;

        // Check if Zod schema uses .nullish() instead of .nullable()
        if (targetProp.metadata.nullish === true) {
          signals.push({
            id: `ZOD001-${entity.name}-${prop.name}`,
            ruleId: "ZOD001",
            layers: ["database", "frontend"],
            severity: "medium",
            changeType: "potentially_breaking",
            confidence: 1.0,
            description: `Nullish mismatch: '${prop.name}' in '${entity.name}' uses .nullish() in Zod but Prisma nullable fields never return undefined`,
            evidence: [
              {
                layer: "database",
                sourceFile: source.sourceFile,
                entityName: entity.name,
                detail: `Field '${prop.name}' is nullable (T | null)`,
              },
              {
                layer: "frontend",
                sourceFile: target.sourceFile,
                entityName: targetEntity.name,
                detail: `Property '${targetProp.name}' uses .nullish() (T | null | undefined) — ${targetProp.metadata.originalZodType ?? "unknown"}`,
              },
            ],
            suggestion: `Use .nullable() instead of .nullish() for '${prop.name}' in the Zod read schema — Prisma never returns undefined`,
          });
        }
      }
    }

    return signals;
  },
};
