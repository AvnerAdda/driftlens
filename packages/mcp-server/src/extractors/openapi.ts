import { readFile } from "node:fs/promises";
import { validate, dereference } from "@scalar/openapi-parser";
import { z } from "zod";
import type {
  LayerState,
  Entity,
  Property,
  ExtractorError,
  Result,
} from "@driftlens/types";
import { ok, err } from "@driftlens/types";

function mapOpenApiType(type: unknown): string {
  if (typeof type === "string") return type;
  if (Array.isArray(type)) return type.filter((t) => t !== "null").join(" | ");
  return "unknown";
}

function extractSchemaProperties(
  schema: Record<string, unknown>,
): Property[] {
  const properties: Property[] = [];
  const props = schema.properties as Record<string, Record<string, unknown>> | undefined;
  const requiredFields = (schema.required as string[]) ?? [];

  if (!props) return properties;

  for (const [name, propDef] of Object.entries(props)) {
    properties.push({
      name,
      type: mapOpenApiType(propDef.type),
      required: requiredFields.includes(name),
      metadata: {
        format: propDef.format ?? null,
        nullable: propDef.nullable ?? false,
      },
    });
  }

  return properties;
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

  let validation;
  try {
    validation = await validate(content);
  } catch (e) {
    return err({
      code: "parse_error",
      message: e instanceof Error ? e.message : "Failed to parse OpenAPI document",
      sourceFile: filePath,
      retryable: false,
    });
  }

  if (!validation.valid) {
    const message = validation.errors?.[0]?.message ?? "Invalid OpenAPI document";
    return err({
      code: "parse_error",
      message,
      sourceFile: filePath,
      retryable: false,
    });
  }

  let schema;
  try {
    const result = await dereference(content);
    schema = result.schema;
  } catch (e) {
    return err({
      code: "parse_error",
      message: e instanceof Error ? e.message : "Failed to dereference OpenAPI document",
      sourceFile: filePath,
      retryable: false,
    });
  }
  if (!schema) {
    return err({
      code: "parse_error",
      message: "Failed to dereference OpenAPI document",
      sourceFile: filePath,
      retryable: false,
    });
  }

  const entities: Entity[] = [];

  // Extract component schemas
  const schemas = (schema as Record<string, unknown>).components as
    | Record<string, unknown>
    | undefined;
  const componentSchemas = schemas?.schemas as
    | Record<string, Record<string, unknown>>
    | undefined;

  if (componentSchemas) {
    for (const [name, schemaDef] of Object.entries(componentSchemas)) {
      entities.push({
        name,
        kind: "schema",
        properties: extractSchemaProperties(schemaDef),
      });
    }
  }

  // Extract paths as endpoint entities
  const paths = (schema as Record<string, unknown>).paths as
    | Record<string, Record<string, unknown>>
    | undefined;
  const HTTP_METHODS = ["get", "post", "put", "delete", "patch", "head", "options"];

  if (paths) {
    for (const [path, pathItem] of Object.entries(paths)) {
      for (const [method, operation] of Object.entries(pathItem)) {
        if (HTTP_METHODS.includes(method) && operation) {
          const op = operation as Record<string, unknown>;
          entities.push({
            name: `${method.toUpperCase()} ${path}`,
            kind: "endpoint",
            properties: [
              {
                name: "operationId",
                type: "string",
                required: false,
                metadata: { value: op.operationId ?? null },
              },
            ],
          });
        }
      }
    }
  }

  return ok({
    layer: "api",
    format: "openapi",
    sourceFile: filePath,
    extractedAt: new Date().toISOString(),
    entities,
    metadata: { version: validation.version },
  });
}

export const openapiExtractor = {
  name: "extract_openapi_spec",
  description: "Extract entities and properties from an OpenAPI/Swagger specification",
  inputSchema: z.object({ filePath: z.string() }),
  handler,
} as const;

/** Convenience wrapper for direct use */
export async function extractOpenApi(filePath: string): Promise<Result<LayerState, ExtractorError>> {
  return handler({ filePath });
}
