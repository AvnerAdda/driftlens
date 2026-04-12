import type { DriftRule } from "@driftlens/types";
import { db001TypeMismatch } from "./db001-type-mismatch.js";
import { db002NullableMismatch } from "./db002-nullable-mismatch.js";
import { db003MissingField } from "./db003-missing-field.js";

export const ALL_RULES: DriftRule[] = [
  db001TypeMismatch,
  db002NullableMismatch,
  db003MissingField,
];

export function getRuleById(id: string): DriftRule | undefined {
  return ALL_RULES.find((r) => r.id === id);
}

export { db001TypeMismatch, db002NullableMismatch, db003MissingField };
