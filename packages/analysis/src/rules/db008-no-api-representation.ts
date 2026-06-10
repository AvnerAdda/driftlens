import type { DriftRule, DriftSignal, LayerState } from "@driftlens/types";
import type { EntityRegistry } from "../entity-registry.js";

/**
 * DB008: DB model has no API representation.
 *
 * This is the inverse of the old API003 — instead of asking "does this API schema
 * have a DB model?", we ask "does this DB model have an API schema?".
 * Far fewer false positives because most DB models *should* have API representations,
 * while most API schemas (DTOs, errors, pagination) are *supposed* to lack DB counterparts.
 *
 * Uses the entity registry's unmatched list rather than doing its own matching.
 * The registry's unmatched list already spans every API spec, so the rule is
 * invoked once per DB layer (not once per spec) and its evidence cites each
 * spec that was searched.
 */
export function createDb008Rule(
  registry: EntityRegistry,
  apiLayers: LayerState[],
): DriftRule {
  return {
    id: "DB008",
    name: "DB model has no API representation",
    description:
      "Database model has no corresponding schema in any API specification",
    sourceLayers: ["database"],
    targetLayers: ["api"],
    changeType: "informational",

    detect(source: LayerState, _target: LayerState): DriftSignal[] {
      const signals: DriftSignal[] = [];

      // Only cite specs that actually define schemas — an empty spec carries no signal
      const specsWithSchemas = apiLayers
        .map((layer) => ({
          sourceFile: layer.sourceFile,
          schemaCount: layer.entities.filter((e) => e.kind === "schema").length,
        }))
        .filter((spec) => spec.schemaCount > 0);
      if (specsWithSchemas.length === 0) return signals;

      for (const { name, sourceFile } of registry.unmatchedDbModels) {
        // Only fire for models from this source layer
        if (sourceFile !== source.sourceFile) continue;

        signals.push({
          id: `DB008-${name}`,
          ruleId: "DB008",
          layers: ["database", "api"],
          severity: "low",
          changeType: "informational",
          confidence: 1.0,
          description: `Database model '${name}' has no corresponding API schema`,
          evidence: [
            {
              layer: "database",
              sourceFile,
              entityName: name,
              detail: `Model '${name}' is defined in the database schema`,
            },
            ...specsWithSchemas.map((spec) => ({
              layer: "api",
              sourceFile: spec.sourceFile,
              entityName: "",
              detail: `No matching schema found among ${spec.schemaCount} API schema(s)`,
            })),
          ],
          suggestion: `This may be intentional (e.g., internal models, audit tables). Suppress with .driftlensignore if expected.`,
        });
      }

      return signals;
    },
  };
}
