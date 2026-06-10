export { detectDrift } from "./detect.js";
export { ALL_RULES, STATIC_RULES, getRuleById, createDb008Rule } from "./rules/index.js";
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
} from "./rules/index.js";
export { buildEntityRegistry } from "./entity-registry.js";
export type { EntityRegistry } from "./entity-registry.js";
export { areTypesCompatible } from "./type-mapping.js";
export {
  normalizeEntityName,
  diceCoefficient,
  fieldJaccard,
  directionalOverlap,
  findMatchingEntity,
  findMatchingProperty,
  setActiveRegistry,
  clearActiveRegistry,
} from "./entity-resolution.js";
export {
  classifySchema,
  shouldSkipEntityMatching,
  extractCoreEntityName,
  isSecurityField,
  isInfrastructureField,
} from "./schema-classification.js";
export type { SchemaClass } from "./schema-classification.js";
export {
  loadDriftlensIgnore,
  loadBulkSuppressions,
  isSignalSuppressed,
  partitionSignals,
  generateBulkSuppressions,
  findUnusedSuppressions,
} from "./suppression.js";
export type { SuppressionStore, SuppressionError } from "./suppression.js";
