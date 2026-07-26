import { readFile, readdir, stat } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { getSchema } from "@mrleebo/prisma-ast";
import { z } from "zod";
import type {
  LayerState,
  Entity,
  Property,
  ExtractorError,
  Result,
} from "@driftlens/types";
import { ok, err } from "@driftlens/types";

const PRISMA_TYPE_MAP: Record<string, string> = {
  String: "string",
  Boolean: "boolean",
  Int: "integer",
  BigInt: "bigint",
  Float: "number",
  Decimal: "number",
  DateTime: "string",
  Json: "object",
  Bytes: "string",
};

function normalizePrismaType(fieldType: string | { type: string; name: string }): string {
  const typeName = typeof fieldType === "string" ? fieldType : fieldType.name;
  return PRISMA_TYPE_MAP[typeName] ?? typeName;
}

function collectEnumNames(schema: { list: Array<{ type: string; name?: string }> }): Set<string> {
  const enumNames = new Set<string>();
  for (const block of schema.list) {
    if (block.type === "enum" && block.name) enumNames.add(block.name);
  }
  return enumNames;
}

function isRelationField(
  field: { fieldType: string | { type: string; name: string }; attributes?: Array<{ name: string }> },
  enumNames: Set<string>,
): boolean {
  // Explicit @relation attribute
  if (field.attributes?.some((a) => a.name === "relation")) return true;
  // Implicit relation: field type is neither a known Prisma scalar nor a declared enum
  const typeName = typeof field.fieldType === "string" ? field.fieldType : field.fieldType.name;
  if (typeName in PRISMA_TYPE_MAP) return false;
  return !enumNames.has(typeName);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function extractRelationScalarFields(
  relationField: { name: string; attributes?: Array<{ name: string; args?: unknown[] }> },
): Array<{ scalarField: string; relationName: string }> {
  const fields: Array<{ scalarField: string; relationName: string }> = [];

  for (const attribute of relationField.attributes ?? []) {
    if (attribute.name !== "relation") continue;
    for (const arg of attribute.args ?? []) {
      if (!isRecord(arg) || !isRecord(arg.value)) continue;
      const keyValue = arg.value;
      if (keyValue.type !== "keyValue" || keyValue.key !== "fields") continue;
      if (!isRecord(keyValue.value) || keyValue.value.type !== "array") continue;
      const fieldNames = Array.isArray(keyValue.value.args) ? keyValue.value.args : [];
      for (const fieldName of fieldNames) {
        if (typeof fieldName === "string") {
          fields.push({ scalarField: fieldName, relationName: relationField.name });
        }
      }
    }
  }

  return fields;
}

const IGNORED_PRISMA_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "migrations",
]);

async function resolvePackageJsonSchema(filePath: string): Promise<string | undefined> {
  try {
    const content = await readFile(filePath, "utf-8");
    const parsed = JSON.parse(content) as { prisma?: { schema?: unknown } };
    if (typeof parsed.prisma?.schema !== "string") return undefined;
    return resolve(dirname(filePath), parsed.prisma.schema);
  } catch {
    return undefined;
  }
}

async function resolvePrismaConfigSchema(filePath: string): Promise<string | undefined> {
  try {
    const content = await readFile(filePath, "utf-8");
    const match = content.match(/\bschema\s*:\s*["'`]([^"'`]+)["'`]/)
      ?? content.match(/\bschema\s*=\s*["'`]([^"'`]+)["'`]/);
    if (!match) return undefined;
    return resolve(dirname(filePath), match[1]);
  } catch {
    return undefined;
  }
}

async function resolveConfiguredSchemaFromDir(dir: string): Promise<string | undefined> {
  const packageSchema = await resolvePackageJsonSchema(join(dir, "package.json"));
  if (packageSchema) return packageSchema;

  for (const configName of ["prisma.config.ts", "prisma.config.js", "prisma.config.mjs", "prisma.config.cjs"]) {
    const configSchema = await resolvePrismaConfigSchema(join(dir, configName));
    if (configSchema) return configSchema;
  }

  return undefined;
}

async function readPrismaContent(filePath: string): Promise<string> {
  const fileStat = await stat(filePath);

  if (fileStat.isDirectory()) {
    const configuredSchema = await resolveConfiguredSchemaFromDir(filePath);
    if (configuredSchema) {
      return readPrismaContent(configuredSchema);
    }
    return concatenatePrismaDir(filePath);
  }

  if (basename(filePath) === "package.json") {
    const configuredSchema = await resolvePackageJsonSchema(filePath);
    if (configuredSchema) return readPrismaContent(configuredSchema);
  }

  if (basename(filePath).startsWith("prisma.config.")) {
    const configuredSchema = await resolvePrismaConfigSchema(filePath);
    if (configuredSchema) return readPrismaContent(configuredSchema);
  }

  return readFile(filePath, "utf-8");
}

async function findPrismaFiles(dir: string): Promise<string[]> {
  const files: string[] = [];
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const entryPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (IGNORED_PRISMA_DIRS.has(entry.name)) continue;
        files.push(...await findPrismaFiles(entryPath));
        continue;
      }
      if (entry.isFile() && entry.name.endsWith(".prisma")) {
        files.push(entryPath);
      }
    }
  } catch {
    return [];
  }
  return files.sort();
}

async function concatenatePrismaDir(dir: string): Promise<string> {
  const files = await findPrismaFiles(dir);
  return concatenateFiles(files);
}

async function concatenateFiles(files: string[]): Promise<string> {
  const contents: string[] = [];
  for (const file of files) {
    try {
      const content = await readFile(file, "utf-8");
      contents.push(content);
    } catch {
      // Skip unreadable files
    }
  }
  return contents.join("\n\n");
}

/**
 * Strip block comments before parsing — @mrleebo/prisma-ast cannot tokenize
 * them (JSDoc-style comments appear in real-world schemas, e.g. trigger.dev).
 * Quoted strings are respected and line counts are preserved.
 */
function stripBlockComments(source: string): string {
  let out = "";
  let i = 0;
  let inString = false;
  while (i < source.length) {
    const ch = source[i];
    if (inString) {
      out += ch;
      if (ch === '"' && source[i - 1] !== "\\") inString = false;
      i++;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      i++;
      continue;
    }
    if (ch === "/" && source[i + 1] === "/") {
      // line comment (// or ///) — copy through to end of line
      const eol = source.indexOf("\n", i);
      const end = eol === -1 ? source.length : eol;
      out += source.slice(i, end);
      i = end;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      const close = source.indexOf("*/", i + 2);
      const end = close === -1 ? source.length : close + 2;
      // replace the comment with its newlines so line numbers stay stable
      out += source.slice(i, end).replace(/[^\n]/g, "");
      i = end;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

async function handler(input: { filePath: string }): Promise<Result<LayerState, ExtractorError>> {
  const { filePath } = input;
  let content: string;
  try {
    content = await readPrismaContent(filePath);
  } catch {
    return err({
      code: "file_not_found",
      message: `File not found: ${filePath}`,
      sourceFile: filePath,
      retryable: false,
    });
  }

  if (!content.trim()) {
    return err({
      code: "parse_error",
      message: "Empty Prisma schema",
      sourceFile: filePath,
      retryable: false,
    });
  }

  let schema;
  try {
    schema = getSchema(stripBlockComments(content));
  } catch (e) {
    return err({
      code: "parse_error",
      message: e instanceof Error ? e.message : "Failed to parse Prisma schema",
      sourceFile: filePath,
      retryable: false,
    });
  }

  const entities: Entity[] = [];
  const enumNames = collectEnumNames(schema);

  for (const block of schema.list) {
    if (block.type === "model") {
      const relationScalarFields = new Map<string, string>();
      for (const prop of block.properties) {
        if (prop.type !== "field") continue;
        for (const relationScalar of extractRelationScalarFields(prop)) {
          relationScalarFields.set(relationScalar.scalarField, relationScalar.relationName);
        }
      }

      const properties: Property[] = [];
      for (const prop of block.properties) {
        if (prop.type === "field") {
          const isId = prop.attributes?.some((a) => a.name === "id") ?? false;
          const isUnique = prop.attributes?.some((a) => a.name === "unique") ?? false;
          const isRelation = isRelationField(prop, enumNames);
          const relationName = relationScalarFields.get(prop.name);

          properties.push({
            name: prop.name,
            type: normalizePrismaType(prop.fieldType),
            required: !prop.optional,
            metadata: {
              isId,
              isUnique,
              isRelation,
              isRelationScalar: relationName !== undefined,
              ...(relationName ? { relationName } : {}),
              isArray: prop.array ?? false,
              originalType: typeof prop.fieldType === "string" ? prop.fieldType : prop.fieldType.name,
            },
          });
        }
      }
      entities.push({ name: block.name, kind: "table", properties });
    } else if (block.type === "enum") {
      const properties: Property[] = [];
      for (const enumerator of block.enumerators) {
        if (enumerator.type === "enumerator") {
          properties.push({
            name: enumerator.name,
            type: "enum_value",
            required: true,
            metadata: {},
          });
        }
      }
      entities.push({ name: block.name, kind: "enum", properties });
    }
  }

  return ok({
    layer: "database",
    format: "prisma",
    sourceFile: filePath,
    extractedAt: new Date().toISOString(),
    entities,
    metadata: {},
  });
}

export const prismaExtractor = {
  name: "extract_prisma_schema",
  description: "Extract entities and properties from a Prisma schema file or directory",
  inputSchema: z.object({ filePath: z.string() }),
  handler,
} as const;

/** Convenience wrapper for direct use */
export async function extractPrisma(filePath: string): Promise<Result<LayerState, ExtractorError>> {
  return handler({ filePath });
}
