import type { Entity, LayerState } from "@driftlens/types";

export function normalizeEntityName(name: string): string {
  // Convert to lowercase for comparison
  // Handle PascalCase, camelCase, snake_case, kebab-case
  return name
    .replace(/([a-z])([A-Z])/g, "$1_$2")
    .replace(/[-\s]/g, "_")
    .toLowerCase();
}

export function findMatchingEntity(
  name: string,
  targetState: LayerState,
): Entity | undefined {
  const normalized = normalizeEntityName(name);
  return targetState.entities.find(
    (e) => normalizeEntityName(e.name) === normalized,
  );
}

export function findMatchingProperty(
  name: string,
  entity: Entity,
): Entity["properties"][number] | undefined {
  const normalized = normalizeEntityName(name);
  return entity.properties.find(
    (p) => normalizeEntityName(p.name) === normalized,
  );
}
