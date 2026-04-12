import { readFile } from "node:fs/promises";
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

function isRelationField(
  field: { fieldType: string | { type: string; name: string }; attributes?: Array<{ name: string }> },
): boolean {
  // Explicit @relation attribute
  if (field.attributes?.some((a) => a.name === "relation")) return true;
  // Implicit relation: field type is not a known Prisma scalar
  const typeName = typeof field.fieldType === "string" ? field.fieldType : field.fieldType.name;
  return !(typeName in PRISMA_TYPE_MAP);
}

async function handler(input: { filePath: string }): Promise<Result<LayerState, ExtractorError>> {
  const { filePath } = input;
  let content: string;
  try {
    content = await readFile(filePath, "utf-8");
  } catch {
    return err({
      code: "file_not_found",
      message: `File not found: ${filePath}`,
      sourceFile: filePath,
      retryable: false,
    });
  }

  let schema;
  try {
    schema = getSchema(content);
  } catch (e) {
    return err({
      code: "parse_error",
      message: e instanceof Error ? e.message : "Failed to parse Prisma schema",
      sourceFile: filePath,
      retryable: false,
    });
  }

  const entities: Entity[] = [];

  for (const block of schema.list) {
    if (block.type === "model") {
      const properties: Property[] = [];
      for (const prop of block.properties) {
        if (prop.type === "field") {
          const isId = prop.attributes?.some((a) => a.name === "id") ?? false;
          const isUnique = prop.attributes?.some((a) => a.name === "unique") ?? false;
          const isRelation = isRelationField(prop);

          properties.push({
            name: prop.name,
            type: normalizePrismaType(prop.fieldType),
            required: !prop.optional,
            metadata: {
              isId,
              isUnique,
              isRelation,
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
  description: "Extract entities and properties from a Prisma schema file",
  inputSchema: z.object({ filePath: z.string() }),
  handler,
} as const;

/** Convenience wrapper for direct use */
export async function extractPrisma(filePath: string): Promise<Result<LayerState, ExtractorError>> {
  return handler({ filePath });
}
