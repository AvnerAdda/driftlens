import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createJiti } from "jiti";
import { Node, Project, type Expression, type ObjectLiteralExpression, type VariableStatement } from "ts-morph";
import { z } from "zod";
import type {
  LayerState,
  Entity,
  Property,
  ExtractorError,
  Result,
} from "@driftlens/types";
import { ok, err } from "@driftlens/types";

/** Check if a value is a Zod v3 schema */
function isZodV3Schema(value: unknown): value is z.ZodTypeAny {
  return (
    value !== null &&
    typeof value === "object" &&
    "_def" in value &&
    !("_zod" in value) &&
    typeof (value as Record<string, unknown>)._def === "object"
  );
}

/** Check if a value is a Zod v4 schema */
function isZodV4Schema(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === "object" &&
    "_zod" in value &&
    typeof (value as Record<string, unknown>)._zod === "object"
  );
}

function isZodSchema(value: unknown): value is z.ZodTypeAny {
  return isZodV3Schema(value) || isZodV4Schema(value);
}

function getZodDef(schema: z.ZodTypeAny): Record<string, unknown> | undefined {
  if (isZodV3Schema(schema)) {
    return schema._def as Record<string, unknown>;
  }

  const zodInternals = (schema as unknown as { _zod?: { def?: unknown } })._zod;
  if (zodInternals?.def && typeof zodInternals.def === "object") {
    return zodInternals.def as Record<string, unknown>;
  }

  return undefined;
}

const ZOD_V4_TYPE_NAMES: Record<string, string> = {
  string: "ZodString",
  number: "ZodNumber",
  boolean: "ZodBoolean",
  bigint: "ZodBigInt",
  date: "ZodDate",
  enum: "ZodEnum",
  array: "ZodArray",
  nullable: "ZodNullable",
  optional: "ZodOptional",
  default: "ZodDefault",
  pipe: "ZodEffects",
  transform: "ZodEffects",
  object: "ZodObject",
  record: "ZodRecord",
  union: "ZodUnion",
  literal: "ZodLiteral",
  unknown: "ZodUnknown",
  any: "ZodAny",
  null: "ZodNull",
  undefined: "ZodUndefined",
};

/** Get the Zod type name from v3 _def or v4 _zod.def structures. */
function getZodTypeName(schema: z.ZodTypeAny): string {
  const def = getZodDef(schema);
  if (!def) return "unknown";

  // v3: typeName is directly on _def
  if ("typeName" in def && typeof def.typeName === "string") {
    return def.typeName;
  }
  if ("type" in def && typeof def.type === "string") {
    return ZOD_V4_TYPE_NAMES[def.type] ?? "unknown";
  }
  return "unknown";
}

function getInnerSchema(schema: z.ZodTypeAny, key: "innerType" | "type" | "schema" | "element"): z.ZodTypeAny | undefined {
  const def = getZodDef(schema);
  const value = def?.[key];
  return isZodSchema(value) ? value : undefined;
}

function getObjectShape(schema: z.ZodTypeAny): Record<string, z.ZodTypeAny> {
  const directShape = (schema as unknown as { shape?: unknown }).shape;
  if (directShape && typeof directShape === "object") {
    return directShape as Record<string, z.ZodTypeAny>;
  }

  const def = getZodDef(schema);
  const shape = def?.shape;
  if (typeof shape === "function") {
    return shape() as Record<string, z.ZodTypeAny>;
  }
  if (shape && typeof shape === "object") {
    return shape as Record<string, z.ZodTypeAny>;
  }

  return {};
}

interface ResolvedType {
  type: string;
  nullable: boolean;
  nullish: boolean;
  isArray: boolean;
  isEnum: boolean;
  enumValues?: string[];
  originalZodType: string;
}

/** Resolve a Zod schema into our normalized type representation */
function resolveZodType(schema: z.ZodTypeAny): ResolvedType {
  const typeName = getZodTypeName(schema);

  switch (typeName) {
    case "ZodString":
      return { type: "string", nullable: false, nullish: false, isArray: false, isEnum: false, originalZodType: "z.string()" };
    case "ZodNumber":
      return { type: "number", nullable: false, nullish: false, isArray: false, isEnum: false, originalZodType: "z.number()" };
    case "ZodBoolean":
      return { type: "boolean", nullable: false, nullish: false, isArray: false, isEnum: false, originalZodType: "z.boolean()" };
    case "ZodBigInt":
      return { type: "bigint", nullable: false, nullish: false, isArray: false, isEnum: false, originalZodType: "z.bigint()" };
    case "ZodDate":
      return { type: "string", nullable: false, nullish: false, isArray: false, isEnum: false, originalZodType: "z.date()" };

    case "ZodEnum": {
      const def = getZodDef(schema);
      const rawValues = Array.isArray(def?.values)
        ? def.values
        : def?.entries && typeof def.entries === "object"
          ? Object.values(def.entries)
          : [];
      const values = rawValues.filter((value): value is string => typeof value === "string");
      return { type: "enum", nullable: false, nullish: false, isArray: false, isEnum: true, enumValues: values, originalZodType: `z.enum(${JSON.stringify(values)})` };
    }

    case "ZodNativeEnum": {
      const enumObj = (getZodDef(schema)?.values ?? {}) as Record<string, string | number>;
      const values = Object.values(enumObj).filter((v): v is string => typeof v === "string");
      return { type: "enum", nullable: false, nullish: false, isArray: false, isEnum: true, enumValues: values, originalZodType: "z.nativeEnum(...)" };
    }

    case "ZodArray": {
      const arrayInner = getInnerSchema(schema, "type") ?? getInnerSchema(schema, "element");
      if (!arrayInner) return { type: "object", nullable: false, nullish: false, isArray: true, isEnum: false, originalZodType: "z.array(...)" };
      const inner = resolveZodType(arrayInner);
      return { ...inner, isArray: true, originalZodType: `z.array(${inner.originalZodType})` };
    }

    case "ZodNullable": {
      const innerSchema = getInnerSchema(schema, "innerType");
      if (!innerSchema) return { type: "object", nullable: true, nullish: false, isArray: false, isEnum: false, originalZodType: "z.unknown().nullable()" };
      const inner = resolveZodType(innerSchema);
      return { ...inner, nullable: true, originalZodType: `${inner.originalZodType}.nullable()` };
    }

    case "ZodOptional": {
      const innerSchema = getInnerSchema(schema, "innerType");
      if (!innerSchema) return { type: "object", nullable: false, nullish: false, isArray: false, isEnum: false, originalZodType: "z.unknown().optional()" };
      const inner = resolveZodType(innerSchema);
      // .nullish() = .nullable().optional() — if inner is already nullable, this is nullish
      if (inner.nullable) {
        return { ...inner, nullish: true, originalZodType: `${inner.originalZodType.replace(".nullable()", "")}.nullish()` };
      }
      return { ...inner, originalZodType: `${inner.originalZodType}.optional()` };
    }

    case "ZodDefault": {
      const innerSchema = getInnerSchema(schema, "innerType");
      if (!innerSchema) return { type: "object", nullable: false, nullish: false, isArray: false, isEnum: false, originalZodType: "z.unknown().default(...)" };
      const inner = resolveZodType(innerSchema);
      return { ...inner, originalZodType: `${inner.originalZodType}.default(...)` };
    }

    case "ZodEffects": {
      const innerSchema = getInnerSchema(schema, "schema") ?? getInnerSchema(schema, "innerType");
      if (!innerSchema) return { type: "object", nullable: false, nullish: false, isArray: false, isEnum: false, originalZodType: "z.effect(...)" };
      const inner = resolveZodType(innerSchema);
      return inner;
    }

    case "ZodObject":
      return { type: "object", nullable: false, nullish: false, isArray: false, isEnum: false, originalZodType: "z.object({...})" };

    case "ZodRecord":
      return { type: "object", nullable: false, nullish: false, isArray: false, isEnum: false, originalZodType: "z.record(...)" };

    case "ZodUnion": {
      // Try to resolve a simple union
      const def = getZodDef(schema);
      const options = Array.isArray(def?.options) ? def.options as z.ZodTypeAny[] : [];
      const nonNull = options.filter((o) => getZodTypeName(o) !== "ZodNull" && getZodTypeName(o) !== "ZodUndefined");
      if (nonNull.length === 1) {
        const inner = resolveZodType(nonNull[0]);
        const hasNull = options.some((o) => getZodTypeName(o) === "ZodNull");
        const hasUndefined = options.some((o) => getZodTypeName(o) === "ZodUndefined");
        return { ...inner, nullable: inner.nullable || hasNull, nullish: (inner.nullable || hasNull) && hasUndefined };
      }
      return { type: "object", nullable: false, nullish: false, isArray: false, isEnum: false, originalZodType: "z.union([...])" };
    }

    case "ZodLiteral":
      return { type: typeof getZodDef(schema)?.value, nullable: false, nullish: false, isArray: false, isEnum: false, originalZodType: `z.literal(${JSON.stringify(getZodDef(schema)?.value)})` };

    case "ZodUnknown":
    case "ZodAny":
      return { type: "object", nullable: false, nullish: false, isArray: false, isEnum: false, originalZodType: `z.${typeName === "ZodAny" ? "any" : "unknown"}()` };

    default:
      return { type: "object", nullable: false, nullish: false, isArray: false, isEnum: false, originalZodType: typeName };
  }
}

/** Check if a Zod schema is a z.object() (possibly wrapped) */
function isObjectSchema(schema: z.ZodTypeAny): boolean {
  const typeName = getZodTypeName(schema);
  if (typeName === "ZodObject") return true;
  // Unwrap wrappers
  if (typeName === "ZodNullable" || typeName === "ZodOptional" || typeName === "ZodDefault") {
    const inner = getInnerSchema(schema, "innerType");
    return inner ? isObjectSchema(inner) : false;
  }
  if (typeName === "ZodEffects") {
    const inner = getInnerSchema(schema, "schema") ?? getInnerSchema(schema, "innerType");
    return inner ? isObjectSchema(inner) : false;
  }
  return false;
}

/** Extract the ZodObject shape from a possibly-wrapped schema */
function unwrapToObject(schema: z.ZodTypeAny): z.ZodObject<Record<string, z.ZodTypeAny>> | null {
  const typeName = getZodTypeName(schema);
  if (typeName === "ZodObject") return schema as z.ZodObject<Record<string, z.ZodTypeAny>>;
  if (typeName === "ZodNullable" || typeName === "ZodOptional" || typeName === "ZodDefault") {
    const inner = getInnerSchema(schema, "innerType");
    return inner ? unwrapToObject(inner) : null;
  }
  if (typeName === "ZodEffects") {
    const inner = getInnerSchema(schema, "schema") ?? getInnerSchema(schema, "innerType");
    return inner ? unwrapToObject(inner) : null;
  }
  return null;
}

/** Check if a Zod schema is a standalone enum (not part of an object) */
function isEnumSchema(schema: z.ZodTypeAny): boolean {
  const typeName = getZodTypeName(schema);
  return typeName === "ZodEnum" || typeName === "ZodNativeEnum";
}

/** Extract properties from a ZodObject's shape */
function extractProperties(objectSchema: z.ZodObject<Record<string, z.ZodTypeAny>>): Property[] {
  const shape = getObjectShape(objectSchema);
  const properties: Property[] = [];

  for (const [name, fieldSchema] of Object.entries(shape)) {
    const resolved = resolveZodType(fieldSchema as z.ZodTypeAny);
    const isOptional = getZodTypeName(fieldSchema as z.ZodTypeAny) === "ZodOptional"
      || resolved.nullish;

    properties.push({
      name,
      type: resolved.type,
      required: !isOptional && !resolved.nullable,
      metadata: {
        nullable: resolved.nullable,
        nullish: resolved.nullish,
        isArray: resolved.isArray,
        originalZodType: resolved.originalZodType,
        ...(resolved.isEnum && resolved.enumValues ? { enumValues: resolved.enumValues } : {}),
      },
    });
  }

  return properties;
}

interface TrpcProcedureDef {
  type?: unknown;
  inputs?: unknown;
  output?: unknown;
}

interface TrpcRouterLike {
  _def: { procedures: Record<string, unknown> };
}

/**
 * Duck-types a tRPC router built via `t.router({...})` — checked structurally
 * (no @trpc/server import) so any tRPC v10/v11-shaped router is recognized
 * regardless of the consuming project's exact version.
 */
function isTrpcRouter(value: unknown): value is TrpcRouterLike {
  if (value === null || typeof value !== "object") return false;
  const def = (value as { _def?: unknown })._def;
  if (def === null || typeof def !== "object") return false;
  const procedures = (def as { procedures?: unknown }).procedures;
  return procedures !== null && typeof procedures === "object";
}

function getTrpcProcedureDef(procedure: unknown): TrpcProcedureDef | undefined {
  // A built procedure is callable (typeof "function") with `_def` attached as
  // a property, not a plain object — unlike the router itself.
  if (procedure === null || (typeof procedure !== "object" && typeof procedure !== "function")) return undefined;
  const def = (procedure as { _def?: unknown })._def;
  if (def === null || typeof def !== "object") return undefined;
  return def as TrpcProcedureDef;
}

function trpcRouterBaseName(exportName: string): string {
  return exportName.replace(/Router$/, "") || exportName;
}

/** Merge one or more chained `.input(...)` schemas the way tRPC itself does: later fields win. */
function mergedObjectProperties(schemas: unknown[]): Property[] | undefined {
  const objectSchemas = schemas
    .filter((s): s is z.ZodTypeAny => isZodSchema(s) && isObjectSchema(s))
    .map((s) => unwrapToObject(s))
    .filter((s): s is z.ZodObject<Record<string, z.ZodTypeAny>> => s !== null);
  if (objectSchemas.length === 0) return undefined;

  const properties = new Map<string, Property>();
  for (const objectSchema of objectSchemas) {
    for (const prop of extractProperties(objectSchema)) {
      properties.set(prop.name, prop);
    }
  }
  return [...properties.values()];
}

function trpcOutputEntity(
  output: unknown,
  entityName: string,
  procedureType: unknown,
): Entity | undefined {
  if (!isZodSchema(output)) return undefined;
  const metadata = {
    zodSchemaUsage: "read" as const,
    zodSchemaUsageReason: "trpc procedure output",
    ...(typeof procedureType === "string" ? { trpcProcedureType: procedureType } : {}),
  };

  if (isObjectSchema(output)) {
    const objectSchema = unwrapToObject(output);
    if (!objectSchema) return undefined;
    return { name: entityName, kind: "schema", properties: extractProperties(objectSchema), metadata };
  }

  if (isEnumSchema(output)) {
    const resolved = resolveZodType(output);
    const properties: Property[] = (resolved.enumValues ?? []).map((v) => ({
      name: v,
      type: "enum_value",
      required: true,
      metadata: {},
    }));
    return { name: entityName, kind: "enum", properties, metadata };
  }

  return undefined;
}

/**
 * Extract entities from a tRPC router's procedures via runtime introspection.
 * A built procedure's `_def.inputs` (array, merged if `.input()` was chained)
 * and `_def.output` are the real Zod schema objects regardless of whether the
 * source wrote them inline, as an imported const, or behind `satisfies T` —
 * all of that is erased by the time the router is a live runtime object.
 * Inputs are classified "write" (a request/command payload, not an entity's
 * full read shape) and outputs "read", independent of query/mutation/
 * subscription — that dimension only describes the transport, not the shape.
 */
function extractTrpcRouterEntities(router: TrpcRouterLike, exportName: string): Entity[] {
  const entities: Entity[] = [];
  const routerBaseName = trpcRouterBaseName(exportName);

  for (const [procedureName, procedure] of Object.entries(router._def.procedures)) {
    const procDef = getTrpcProcedureDef(procedure);
    if (!procDef) continue;

    const inputs = Array.isArray(procDef.inputs) ? procDef.inputs : [];
    const inputProperties = mergedObjectProperties(inputs);
    if (inputProperties) {
      entities.push({
        name: `${routerBaseName}.${procedureName}.input`,
        kind: "schema",
        properties: inputProperties,
        metadata: {
          zodSchemaUsage: "write",
          zodSchemaUsageReason: "trpc procedure input",
          ...(typeof procDef.type === "string" ? { trpcProcedureType: procDef.type } : {}),
        },
      });
    }

    if (procDef.output !== undefined) {
      const outputEntity = trpcOutputEntity(procDef.output, `${routerBaseName}.${procedureName}.output`, procDef.type);
      if (outputEntity) entities.push(outputEntity);
    }
  }

  return entities;
}

type ZodSchemaUsage = "read" | "write" | "unknown";

interface ZodSchemaClassification extends Record<string, unknown> {
  zodSchemaUsage: ZodSchemaUsage;
  zodSchemaUsageReason: string;
}

const WRITE_PATH_SEGMENTS = new Set([
  "action",
  "actions",
  "server-actions",
  "command",
  "commands",
  "form",
  "forms",
  "mutation",
  "mutations",
]);

const READ_PATH_SEGMENTS = new Set([
  "contract",
  "contracts",
  "output",
  "outputs",
  "response",
  "responses",
]);

const WRITE_NAME_PREFIXES = [
  "add",
  "archive",
  "approve",
  "cancel",
  "change",
  "complete",
  "connect",
  "create",
  "delete",
  "disconnect",
  "generate",
  "invite",
  "patch",
  "reject",
  "remove",
  "reset",
  "restore",
  "revoke",
  "send",
  "set",
  "start",
  "stop",
  "submit",
  "toggle",
  "update",
  "upload",
  "upsert",
];

const READ_NAME_PREFIXES = ["fetch", "get", "list", "read", "view"];

const WRITE_NAME_SUFFIXES = [
  "Action",
  "Args",
  "Body",
  "Command",
  "Form",
  "FormData",
  "Input",
  "Inputs",
  "Mutation",
  "Params",
  "Payload",
  "Request",
];

const READ_NAME_SUFFIXES = [
  "Dto",
  "DTO",
  "Output",
  "Public",
  "Read",
  "Response",
  "Result",
  "View",
];

function hasCamelPrefix(name: string, prefix: string): boolean {
  if (!name.toLowerCase().startsWith(prefix)) return false;
  const next = name.at(prefix.length);
  return next !== undefined && /[A-Z0-9]/.test(next);
}

function zodClassificationCoreName(exportName: string): string {
  return exportName.replace(/Schema$/, "").replace(/Enum$/, "");
}

function pathSegments(filePath: string): string[] {
  return filePath.replaceAll("\\", "/").split("/").filter(Boolean).map((segment) => segment.toLowerCase());
}

function classifyZodSchemaUsage(exportName: string, filePath: string): ZodSchemaClassification {
  const segments = pathSegments(filePath);
  const writeSegment = segments.find((segment) => WRITE_PATH_SEGMENTS.has(segment));
  if (writeSegment) {
    return { zodSchemaUsage: "write", zodSchemaUsageReason: `path segment '${writeSegment}'` };
  }

  const coreName = zodClassificationCoreName(exportName);
  const writePrefix = WRITE_NAME_PREFIXES.find((prefix) => hasCamelPrefix(coreName, prefix));
  if (writePrefix) {
    return { zodSchemaUsage: "write", zodSchemaUsageReason: `export prefix '${writePrefix}'` };
  }

  const writeSuffix = WRITE_NAME_SUFFIXES.find((suffix) => coreName.endsWith(suffix) && coreName.length > suffix.length);
  if (writeSuffix) {
    return { zodSchemaUsage: "write", zodSchemaUsageReason: `export suffix '${writeSuffix}'` };
  }

  const readSegment = segments.find((segment) => READ_PATH_SEGMENTS.has(segment));
  if (readSegment) {
    return { zodSchemaUsage: "read", zodSchemaUsageReason: `path segment '${readSegment}'` };
  }

  const readPrefix = READ_NAME_PREFIXES.find((prefix) => hasCamelPrefix(coreName, prefix));
  if (readPrefix) {
    return { zodSchemaUsage: "read", zodSchemaUsageReason: `export prefix '${readPrefix}'` };
  }

  const readSuffix = READ_NAME_SUFFIXES.find((suffix) => coreName.endsWith(suffix) && coreName.length > suffix.length);
  if (readSuffix) {
    return { zodSchemaUsage: "read", zodSchemaUsageReason: `export suffix '${readSuffix}'` };
  }

  return { zodSchemaUsage: "unknown", zodSchemaUsageReason: "no usage hint" };
}

interface StaticResolvedType extends ResolvedType {
  optional: boolean;
}

function unknownStaticType(originalZodType: string): StaticResolvedType {
  return {
    type: "object",
    nullable: false,
    nullish: false,
    optional: false,
    isArray: false,
    isEnum: false,
    originalZodType,
  };
}

function unwrapStaticExpression(expression: Expression): Expression {
  let current = expression;
  while (Node.isParenthesizedExpression(current) || Node.isAsExpression(current)) {
    current = current.getExpression();
  }
  return current;
}

function isZNamespace(expression: Expression): boolean {
  return Node.isIdentifier(expression) && expression.getText() === "z";
}

function getZodMethodCall(expression: Expression): { method: string; receiver: Expression; args: Node[] } | undefined {
  const unwrapped = unwrapStaticExpression(expression);
  if (!Node.isCallExpression(unwrapped)) return undefined;
  const callee = unwrapped.getExpression();
  if (!Node.isPropertyAccessExpression(callee)) return undefined;
  return {
    method: callee.getName(),
    receiver: callee.getExpression(),
    args: unwrapped.getArguments(),
  };
}

function stringLiteralValue(expression: Expression): string | undefined {
  const text = unwrapStaticExpression(expression).getText();
  const match = text.match(/^["'`]([^"'`]*)["'`]$/);
  return match?.[1];
}

function extractStaticEnumValues(expression: Expression): string[] | undefined {
  const unwrapped = unwrapStaticExpression(expression);
  if (!Node.isArrayLiteralExpression(unwrapped)) return undefined;

  const values: string[] = [];
  for (const element of unwrapped.getElements()) {
    const value = stringLiteralValue(element as Expression);
    if (value === undefined) return undefined;
    values.push(value);
  }
  return values;
}

function getVariableInitializers(sourceFileText: string): Map<string, Expression> {
  const project = new Project({ useInMemoryFileSystem: true });
  const sourceFile = project.createSourceFile("input.ts", sourceFileText);
  const initializers = new Map<string, Expression>();

  for (const declaration of sourceFile.getVariableDeclarations()) {
    const initializer = declaration.getInitializer();
    if (initializer) initializers.set(declaration.getName(), initializer);
  }

  return initializers;
}

function resolveStaticZodType(
  expression: Expression,
  initializers: Map<string, Expression>,
  visited = new Set<string>(),
): StaticResolvedType {
  const unwrapped = unwrapStaticExpression(expression);

  if (Node.isIdentifier(unwrapped)) {
    const name = unwrapped.getText();
    const initializer = initializers.get(name);
    if (!initializer || visited.has(name)) return unknownStaticType(name);

    visited.add(name);
    const resolved = resolveStaticZodType(initializer, initializers, visited);
    visited.delete(name);
    return { ...resolved, originalZodType: name };
  }

  const methodCall = getZodMethodCall(unwrapped);
  if (!methodCall) return unknownStaticType(unwrapped.getText());

  const { method, receiver, args } = methodCall;
  const originalZodType = unwrapped.getText();

  if (isZNamespace(unwrapStaticExpression(receiver))) {
    switch (method) {
      case "string":
        return { type: "string", nullable: false, nullish: false, optional: false, isArray: false, isEnum: false, originalZodType };
      case "number":
        return { type: "number", nullable: false, nullish: false, optional: false, isArray: false, isEnum: false, originalZodType };
      case "boolean":
        return { type: "boolean", nullable: false, nullish: false, optional: false, isArray: false, isEnum: false, originalZodType };
      case "bigint":
        return { type: "bigint", nullable: false, nullish: false, optional: false, isArray: false, isEnum: false, originalZodType };
      case "date":
        return { type: "string", nullable: false, nullish: false, optional: false, isArray: false, isEnum: false, originalZodType };
      case "enum": {
        const values = args[0] && Node.isExpression(args[0]) ? extractStaticEnumValues(args[0]) : undefined;
        return { type: "enum", nullable: false, nullish: false, optional: false, isArray: false, isEnum: true, enumValues: values ?? [], originalZodType };
      }
      case "nativeEnum":
        return { type: "enum", nullable: false, nullish: false, optional: false, isArray: false, isEnum: true, enumValues: [], originalZodType };
      case "array": {
        const inner = args[0] && Node.isExpression(args[0])
          ? resolveStaticZodType(args[0], initializers, visited)
          : unknownStaticType("z.unknown()");
        return { ...inner, isArray: true, originalZodType };
      }
      case "object":
      case "record":
        return { type: "object", nullable: false, nullish: false, optional: false, isArray: false, isEnum: false, originalZodType };
      case "union": {
        const unionArg = args[0];
        if (!unionArg || !Node.isArrayLiteralExpression(unionArg)) return unknownStaticType(originalZodType);
        const options = unionArg.getElements().filter(Node.isExpression);
        const nullishOptions = new Set(
          options
            .map((option) => getZodMethodCall(option)?.method)
            .filter((optionMethod): optionMethod is string => optionMethod === "null" || optionMethod === "undefined"),
        );
        const nonNullOptions = options.filter((option) => {
          const optionMethod = getZodMethodCall(option)?.method;
          return optionMethod !== "null" && optionMethod !== "undefined";
        });
        if (nonNullOptions.length !== 1) return unknownStaticType(originalZodType);
        const inner = resolveStaticZodType(nonNullOptions[0], initializers, visited);
        const nullable = inner.nullable || nullishOptions.has("null");
        const optional = inner.optional || nullishOptions.has("undefined");
        return { ...inner, nullable, optional, nullish: nullable && optional, originalZodType };
      }
      case "literal": {
        const valueText = args[0]?.getText();
        const type = valueText === undefined
          ? "object"
          : /^["'`]/.test(valueText)
            ? "string"
            : /^(true|false)$/.test(valueText)
              ? "boolean"
              : /^\d/.test(valueText)
                ? "number"
                : "object";
        return { type, nullable: false, nullish: false, optional: false, isArray: false, isEnum: false, originalZodType };
      }
      case "unknown":
      case "any":
      case "null":
      case "undefined":
        return unknownStaticType(originalZodType);
      default:
        return unknownStaticType(originalZodType);
    }
  }

  const inner = resolveStaticZodType(receiver, initializers, visited);
  switch (method) {
    case "nullable":
      return { ...inner, nullable: true, originalZodType };
    case "optional":
      return { ...inner, optional: true, originalZodType };
    case "nullish":
      return { ...inner, nullable: true, nullish: true, optional: true, originalZodType };
    case "array":
      return { ...inner, isArray: true, originalZodType };
    case "default":
    case "catch":
    case "describe":
    case "refine":
    case "superRefine":
    case "transform":
    case "pipe":
    case "brand":
    case "readonly":
      return { ...inner, originalZodType };
    default:
      return unknownStaticType(originalZodType);
  }
}

function findStaticObjectShape(
  expression: Expression,
  initializers: Map<string, Expression>,
  visited = new Set<string>(),
): ObjectLiteralExpression | undefined {
  const unwrapped = unwrapStaticExpression(expression);

  if (Node.isIdentifier(unwrapped)) {
    const name = unwrapped.getText();
    const initializer = initializers.get(name);
    if (!initializer || visited.has(name)) return undefined;
    visited.add(name);
    const shape = findStaticObjectShape(initializer, initializers, visited);
    visited.delete(name);
    return shape;
  }

  const methodCall = getZodMethodCall(unwrapped);
  if (!methodCall) return undefined;

  const { method, receiver, args } = methodCall;
  if (isZNamespace(unwrapStaticExpression(receiver))) {
    const objectArg = args[0];
    return method === "object" && objectArg && Node.isObjectLiteralExpression(objectArg)
      ? objectArg
      : undefined;
  }

  if (["nullable", "optional", "nullish", "default", "catch", "describe", "refine", "superRefine", "transform", "pipe", "brand", "readonly", "strict", "passthrough", "strip"].includes(method)) {
    return findStaticObjectShape(receiver, initializers, visited);
  }

  return undefined;
}

function extractStaticProperties(
  shape: ObjectLiteralExpression,
  initializers: Map<string, Expression>,
): Property[] {
  const properties: Property[] = [];

  for (const prop of shape.getProperties()) {
    if (!Node.isPropertyAssignment(prop)) continue;
    const initializer = prop.getInitializer();
    if (!initializer) continue;

    const resolved = resolveStaticZodType(initializer, initializers);
    properties.push({
      name: prop.getName(),
      type: resolved.type,
      required: !resolved.optional && !resolved.nullable,
      metadata: {
        nullable: resolved.nullable,
        nullish: resolved.nullish,
        isArray: resolved.isArray,
        originalZodType: resolved.originalZodType,
        extractionMode: "static-fallback",
        ...(resolved.isEnum && resolved.enumValues ? { enumValues: resolved.enumValues } : {}),
      },
    });
  }

  return properties;
}

function isExportedVariable(statement: VariableStatement): boolean {
  return statement.isExported();
}

async function extractStaticZodFallback(filePath: string, runtimeError: string): Promise<LayerState | undefined> {
  let content: string;
  try {
    content = await readFile(filePath, "utf-8");
  } catch {
    return undefined;
  }

  try {
    const project = new Project({ useInMemoryFileSystem: true });
    const sourceFile = project.createSourceFile("input.ts", content);
    const initializers = getVariableInitializers(content);
    const entities: Entity[] = [];

    for (const statement of sourceFile.getVariableStatements()) {
      if (!isExportedVariable(statement)) continue;

      for (const declaration of statement.getDeclarations()) {
        const initializer = declaration.getInitializer();
        if (!initializer) continue;

        const exportName = declaration.getName();
        const shape = findStaticObjectShape(initializer, initializers);
        if (shape) {
          entities.push({
            name: exportName.replace(/Schema$/, ""),
            kind: "schema",
            properties: extractStaticProperties(shape, initializers),
            metadata: { extractionMode: "static-fallback", ...classifyZodSchemaUsage(exportName, filePath) },
          });
          continue;
        }

        const resolved = resolveStaticZodType(initializer, initializers);
        if (!resolved.isEnum) continue;
        entities.push({
          name: exportName.replace(/Schema$/, "").replace(/Enum$/, ""),
          kind: "enum",
          properties: (resolved.enumValues ?? []).map((value) => ({
            name: value,
            type: "enum_value",
            required: true,
            metadata: { extractionMode: "static-fallback" },
          })),
          metadata: { extractionMode: "static-fallback", ...classifyZodSchemaUsage(exportName, filePath) },
        });
      }
    }

    if (entities.length === 0) return undefined;
    return {
      layer: "frontend",
      format: "zod",
      sourceFile: filePath,
      extractedAt: new Date().toISOString(),
      entities,
      metadata: {
        extractionMode: "static-fallback",
        runtimeImportError: runtimeError.split("\n")[0],
      },
    };
  } catch {
    return undefined;
  }
}

export interface ZodExtractionOptions {
  timeoutMs?: number;
}

/**
 * Strip `//` and `/* *\/` comments from JSONC source, tracking string
 * boundaries so `/` and `*` inside string values are never mistaken for
 * comment delimiters — tsconfig path-alias values like `"~/*"` and `include`
 * globs like `"**\/*.ts"` both contain literal `/*`/`*\/` sequences that a
 * naive regex-based stripper would misread as real comment markers.
 */
function stripJsonComments(text: string): string {
  let out = "";
  let i = 0;
  let inString = false;
  while (i < text.length) {
    const ch = text[i];

    if (inString) {
      out += ch;
      if (ch === "\\") {
        out += text[i + 1] ?? "";
        i += 2;
        continue;
      }
      if (ch === '"') inString = false;
      i++;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      i++;
      continue;
    }

    if (ch === "/" && text[i + 1] === "/") {
      const eol = text.indexOf("\n", i);
      i = eol === -1 ? text.length : eol;
      continue;
    }

    if (ch === "/" && text[i + 1] === "*") {
      const close = text.indexOf("*/", i + 2);
      i = close === -1 ? text.length : close + 2;
      continue;
    }

    out += ch;
    i++;
  }
  return out;
}

/** Tolerant tsconfig parse: whole-line comments, block comments, trailing commas */
function parseJsonc(text: string): Record<string, unknown> | undefined {
  try {
    const stripped = stripJsonComments(text).replace(/,\s*([}\]])/g, "$1");
    return JSON.parse(stripped) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

interface TsconfigPaths {
  /** Directory `paths` targets resolve against (tsconfig dir + baseUrl) */
  baseDir: string;
  paths: Record<string, string[]>;
}

/** Read `compilerOptions.paths` from a tsconfig, following relative `extends` chains */
async function loadTsconfigPaths(tsconfigPath: string, depth = 0): Promise<TsconfigPaths | undefined> {
  if (depth > 5) return undefined;

  let parsed: Record<string, unknown> | undefined;
  try {
    parsed = parseJsonc(await readFile(tsconfigPath, "utf-8"));
  } catch {
    return undefined;
  }
  if (!parsed) return undefined;

  const compilerOptions = (parsed.compilerOptions ?? {}) as Record<string, unknown>;
  const baseUrl = typeof compilerOptions.baseUrl === "string" ? compilerOptions.baseUrl : undefined;
  const ownPaths =
    compilerOptions.paths && typeof compilerOptions.paths === "object"
      ? (compilerOptions.paths as Record<string, string[]>)
      : undefined;

  if (ownPaths && Object.keys(ownPaths).length > 0) {
    return { baseDir: resolve(dirname(tsconfigPath), baseUrl ?? "."), paths: ownPaths };
  }

  // Paths may live in an extended base config (only relative extends are resolvable here)
  if (typeof parsed.extends === "string" && parsed.extends.startsWith(".")) {
    const parentPath = parsed.extends.endsWith(".json") ? parsed.extends : `${parsed.extends}.json`;
    const parent = await loadTsconfigPaths(resolve(dirname(tsconfigPath), parentPath), depth + 1);
    if (parent && baseUrl) {
      return { baseDir: resolve(dirname(tsconfigPath), baseUrl), paths: parent.paths };
    }
    return parent;
  }

  return undefined;
}

/** Convert tsconfig `paths` patterns into jiti prefix aliases ("@/lib/*" → "/abs/lib") */
function buildAliasMap(config: TsconfigPaths): Record<string, string> {
  const aliases: Record<string, string> = {};
  for (const [pattern, targets] of Object.entries(config.paths)) {
    if (!Array.isArray(targets) || typeof targets[0] !== "string") continue;
    const key = pattern.endsWith("/*") ? pattern.slice(0, -2) : pattern;
    if (!key) continue;
    const target = targets[0].endsWith("/*") ? targets[0].slice(0, -2) : targets[0];
    aliases[key] = resolve(config.baseDir, target);
  }
  return aliases;
}

/** Directory → alias map cache; one scan imports many files from the same packages */
const aliasCache = new Map<string, Record<string, string> | null>();

/** Find path aliases for a file by walking up to the nearest tsconfig with `paths` */
async function resolveTsconfigAliases(filePath: string): Promise<Record<string, string> | undefined> {
  const startDir = dirname(filePath);
  const visited: string[] = [];

  let dir = startDir;
  let found: Record<string, string> | null = null;
  while (true) {
    const cached = aliasCache.get(dir);
    if (cached !== undefined) {
      found = cached;
      break;
    }
    visited.push(dir);

    const config = await loadTsconfigPaths(join(dir, "tsconfig.json"));
    if (config) {
      const aliases = buildAliasMap(config);
      found = Object.keys(aliases).length > 0 ? aliases : null;
      break;
    }

    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  for (const visitedDir of visited) {
    aliasCache.set(visitedDir, found);
  }
  return found ?? undefined;
}

const DEFAULT_ZOD_IMPORT_TIMEOUT_MS = 5_000;

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, filePath: string): Promise<T> {
  let timeout: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error(`Zod schema import timed out after ${timeoutMs}ms: ${filePath}`)),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

async function handler(input: { filePath: string; timeoutMs?: number }): Promise<Result<LayerState, ExtractorError>> {
  const { filePath, timeoutMs = DEFAULT_ZOD_IMPORT_TIMEOUT_MS } = input;

  let mod: Record<string, unknown>;
  try {
    // Try jiti first (handles .ts files without pre-compilation).
    // tsconfig path aliases (@/lib, @db) are resolved so app-internal imports work.
    const alias = await resolveTsconfigAliases(filePath);
    const jiti = createJiti(import.meta.url, {
      interopDefault: true,
      ...(alias ? { alias } : {}),
    });
    mod = await withTimeout(jiti.import(filePath) as Promise<Record<string, unknown>>, timeoutMs, filePath);
  } catch (jitiError) {
    if (jitiError instanceof Error && jitiError.message.includes("timed out")) {
      return err({
        code: "parse_error",
        message: jitiError.message,
        sourceFile: filePath,
        retryable: true,
      });
    }

    // Fallback to native import() for pre-compiled .js files
    try {
      const fileUrl = pathToFileURL(filePath).href;
      mod = await withTimeout(import(fileUrl) as Promise<Record<string, unknown>>, timeoutMs, filePath);
    } catch (nativeError) {
      if (nativeError instanceof Error && nativeError.message.includes("timed out")) {
        return err({
          code: "parse_error",
          message: nativeError.message,
          sourceFile: filePath,
          retryable: true,
        });
      }

      // Detect missing dependencies vs other errors. A deps issue is a missing
      // specifier that is NOT the file itself ("Cannot find package 'zod'
      // imported from <file>" mentions the file, so match the specifier)
      const msg = jitiError instanceof Error ? jitiError.message : "";
      const nativeMsg = nativeError instanceof Error ? nativeError.message : `Failed to import: ${filePath}`;
      const staticFallback = await extractStaticZodFallback(filePath, msg || nativeMsg);
      if (staticFallback) return ok(staticFallback);

      const missingSpecifier = msg.match(/Cannot find (?:package|module) '([^']+)'/)?.[1];
      const isDepsIssue =
        missingSpecifier !== undefined &&
        missingSpecifier !== filePath &&
        !filePath.endsWith(missingSpecifier);
      return err({
        code: isDepsIssue ? "parse_error" : "file_not_found",
        message: isDepsIssue
          ? `Zod schema import failed — project dependencies not installed. Run 'npm install' in the project root first. (${msg.split("\n")[0]})`
          : nativeMsg,
        sourceFile: filePath,
        retryable: isDepsIssue,
      });
    }
  }

  const entities: Entity[] = [];

  for (const [exportName, value] of Object.entries(mod)) {
    if (exportName === "default" || exportName === "__esModule") continue;

    if (isTrpcRouter(value)) {
      entities.push(...extractTrpcRouterEntities(value, exportName));
      continue;
    }

    if (!isZodSchema(value)) continue;

    // Handle z.object() schemas → entities
    if (isObjectSchema(value)) {
      const objectSchema = unwrapToObject(value);
      if (!objectSchema) continue;

      // Derive entity name: strip "Schema" suffix if present
      const entityName = exportName.replace(/Schema$/, "");
      const properties = extractProperties(objectSchema);

      entities.push({
        name: entityName,
        kind: "schema",
        properties,
        metadata: classifyZodSchemaUsage(exportName, filePath),
      });
      continue;
    }

    // Handle standalone z.enum() → enum entities
    if (isEnumSchema(value)) {
      const resolved = resolveZodType(value);
      const entityName = exportName.replace(/Schema$/, "").replace(/Enum$/, "");
      const properties: Property[] = (resolved.enumValues ?? []).map((v) => ({
        name: v,
        type: "enum_value",
        required: true,
        metadata: {},
      }));

      entities.push({
        name: entityName,
        kind: "enum",
        properties,
        metadata: classifyZodSchemaUsage(exportName, filePath),
      });
    }
  }

  return ok({
    layer: "frontend",
    format: "zod",
    sourceFile: filePath,
    extractedAt: new Date().toISOString(),
    entities,
    metadata: {},
  });
}

export const zodExtractor = {
  name: "extract_zod_schema",
  description: "Extract entities and properties from Zod schema definitions via runtime introspection with static fallback",
  inputSchema: z.object({ filePath: z.string(), timeoutMs: z.number().positive().optional() }),
  handler,
} as const;

/** Convenience wrapper for direct use */
export async function extractZod(filePath: string, options: ZodExtractionOptions = {}): Promise<Result<LayerState, ExtractorError>> {
  return handler({ filePath, ...options });
}
