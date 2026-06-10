import type { DriftRule } from "@driftlens/types";
import { db001TypeMismatch } from "./db001-type-mismatch.js";
import { db002NullableMismatch } from "./db002-nullable-mismatch.js";
import { db003MissingField } from "./db003-missing-field.js";
import { db004DeletedDbField } from "./db004-deleted-db-field.js";
import { db005EnumMismatch } from "./db005-enum-mismatch.js";
import { db006UnexposedRelation } from "./db006-unexposed-relation.js";
import { db007ArrayScalarMismatch } from "./db007-array-scalar-mismatch.js";
import { api001StaleFrontend } from "./api001-stale-frontend.js";
import { api002DeletedApiField } from "./api002-deleted-api-field.js";
import { zod001NullishNullable } from "./zod001-nullish-nullable.js";

/** Static rules that don't require the entity registry */
export const STATIC_RULES: DriftRule[] = [
  db001TypeMismatch,
  db002NullableMismatch,
  db003MissingField,
  db004DeletedDbField,
  db005EnumMismatch,
  db006UnexposedRelation,
  db007ArrayScalarMismatch,
  api001StaleFrontend,
  api002DeletedApiField,
  zod001NullishNullable,
];

/**
 * All rules including registry-dependent ones.
 * DB008 is added dynamically by detectDrift after building the registry.
 * This list is used for getRuleById lookups.
 */
export const ALL_RULES: DriftRule[] = [...STATIC_RULES];

export function getRuleById(id: string): DriftRule | undefined {
  return ALL_RULES.find((r) => r.id === id);
}

export {
  db001TypeMismatch,
  db002NullableMismatch,
  db003MissingField,
  db004DeletedDbField,
  db005EnumMismatch,
  db006UnexposedRelation,
  db007ArrayScalarMismatch,
  api001StaleFrontend,
  api002DeletedApiField,
  zod001NullishNullable,
};
export { createDb008Rule } from "./db008-no-api-representation.js";
