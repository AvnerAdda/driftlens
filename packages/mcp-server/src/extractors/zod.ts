import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createJiti } from "jiti";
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

export interface ZodExtractionOptions {
  timeoutMs?: number;
}

/** Tolerant tsconfig parse: whole-line comments, block comments, trailing commas */
function parseJsonc(text: string): Record<string, unknown> | undefined {
  try {
    const stripped = text
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/,\s*([}\]])/g, "$1");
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
      const missingSpecifier = msg.match(/Cannot find (?:package|module) '([^']+)'/)?.[1];
      const isDepsIssue =
        missingSpecifier !== undefined &&
        missingSpecifier !== filePath &&
        !filePath.endsWith(missingSpecifier);
      return err({
        code: isDepsIssue ? "parse_error" : "file_not_found",
        message: isDepsIssue
          ? `Zod schema import failed — project dependencies not installed. Run 'npm install' in the project root first. (${msg.split("\n")[0]})`
          : (nativeError instanceof Error ? nativeError.message : `Failed to import: ${filePath}`),
        sourceFile: filePath,
        retryable: isDepsIssue,
      });
    }
  }

  const entities: Entity[] = [];

  for (const [exportName, value] of Object.entries(mod)) {
    if (exportName === "default" || exportName === "__esModule") continue;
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
  description: "Extract entities and properties from Zod schema definitions via runtime introspection",
  inputSchema: z.object({ filePath: z.string(), timeoutMs: z.number().positive().optional() }),
  handler,
} as const;

/** Convenience wrapper for direct use */
export async function extractZod(filePath: string, options: ZodExtractionOptions = {}): Promise<Result<LayerState, ExtractorError>> {
  return handler({ filePath, ...options });
}
