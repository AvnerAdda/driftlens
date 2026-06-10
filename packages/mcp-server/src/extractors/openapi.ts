import { readFile } from "node:fs/promises";
import { validate, dereference } from "@scalar/openapi-parser";
import { parse as parseYaml } from "yaml";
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

function isNullSchema(member: unknown): boolean {
  return (
    typeof member === "object" &&
    member !== null &&
    (member as Record<string, unknown>).type === "null"
  );
}

/**
 * Resolve a property schema to its effective definition and nullability.
 * Nullability is expressed differently across dialects: OpenAPI 3.0 uses
 * `nullable: true`, 3.1 uses `type: [..., "null"]` or an `anyOf`/`oneOf`
 * union with a `{ type: "null" }` member (the zod-openapi pattern).
 */
function resolveNullability(propDef: Record<string, unknown>): {
  def: Record<string, unknown>;
  nullable: boolean;
} {
  let nullable = propDef.nullable === true;

  if (Array.isArray(propDef.type)) {
    if (propDef.type.includes("null")) nullable = true;
    return { def: propDef, nullable };
  }

  if (propDef.type === undefined) {
    for (const key of ["anyOf", "oneOf"] as const) {
      const members = propDef[key];
      if (!Array.isArray(members) || members.length === 0) continue;
      const nonNull = members.filter((m) => !isNullSchema(m));
      if (nonNull.length < members.length) nullable = true;
      if (nonNull.length === 1 && typeof nonNull[0] === "object" && nonNull[0] !== null) {
        const inner = resolveNullability(nonNull[0] as Record<string, unknown>);
        return { def: inner.def, nullable: nullable || inner.nullable };
      }
      return { def: propDef, nullable };
    }
  }

  return { def: propDef, nullable };
}

function extractSchemaProperties(
  schema: Record<string, unknown>,
): Property[] {
  const properties: Property[] = [];
  const props = schema.properties as Record<string, Record<string, unknown>> | undefined;
  const requiredFields = (schema.required as string[]) ?? [];

  if (!props) return properties;

  for (const [name, propDef] of Object.entries(props)) {
    const { def, nullable } = resolveNullability(propDef);
    const isArray = def.type === "array" || mapOpenApiType(def.type) === "array";
    let type: string;
    if (isArray) {
      const items = def.items as Record<string, unknown> | undefined;
      type = items?.type ? mapOpenApiType(items.type) : "unknown";
    } else {
      type = mapOpenApiType(def.type);
    }

    properties.push({
      name,
      type,
      required: requiredFields.includes(name),
      metadata: {
        format: def.format ?? propDef.format ?? null,
        nullable,
        isArray,
      },
    });
  }

  return properties;
}

function extractEnumProperties(
  schema: Record<string, unknown>,
): Property[] {
  const enumValues = Array.isArray(schema.enum) ? schema.enum : [];

  return enumValues.map((value) => ({
    name: String(value),
    type: "enum_value",
    required: true,
    metadata: {
      value,
    },
  }));
}

type SchemaUsage = "request" | "response";

function refToComponentName(ref: string): string | undefined {
  const prefix = "#/components/schemas/";
  if (!ref.startsWith(prefix)) return undefined;
  return decodeURIComponent(ref.slice(prefix.length));
}

function collectSchemaRefs(schema: unknown, refs: Set<string>): void {
  if (!schema || typeof schema !== "object") return;

  const record = schema as Record<string, unknown>;
  if (typeof record.$ref === "string") {
    const componentName = refToComponentName(record.$ref);
    if (componentName) refs.add(componentName);
  }

  for (const key of ["items", "additionalProperties", "not"] as const) {
    collectSchemaRefs(record[key], refs);
  }

  for (const key of ["allOf", "anyOf", "oneOf"] as const) {
    const schemas = record[key];
    if (Array.isArray(schemas)) {
      for (const nested of schemas) {
        collectSchemaRefs(nested, refs);
      }
    }
  }

  const properties = record.properties;
  if (properties && typeof properties === "object") {
    for (const propertySchema of Object.values(properties)) {
      collectSchemaRefs(propertySchema, refs);
    }
  }
}

function markUsage(
  usage: Map<string, Set<SchemaUsage>>,
  refs: Set<string>,
  kind: SchemaUsage,
): void {
  for (const ref of refs) {
    if (!usage.has(ref)) usage.set(ref, new Set());
    usage.get(ref)!.add(kind);
  }
}

function collectOpenApiSchemaUsage(document: unknown): Map<string, Set<SchemaUsage>> {
  const usage = new Map<string, Set<SchemaUsage>>();
  if (!document || typeof document !== "object") return usage;

  const paths = (document as Record<string, unknown>).paths;
  if (!paths || typeof paths !== "object") return usage;

  const httpMethods = new Set(["get", "post", "put", "delete", "patch", "head", "options"]);

  for (const pathItem of Object.values(paths)) {
    if (!pathItem || typeof pathItem !== "object") continue;
    for (const [method, operation] of Object.entries(pathItem as Record<string, unknown>)) {
      if (!httpMethods.has(method) || !operation || typeof operation !== "object") continue;
      const op = operation as Record<string, unknown>;

      const requestBody = op.requestBody as Record<string, unknown> | undefined;
      const requestContent = requestBody?.content as Record<string, Record<string, unknown>> | undefined;
      if (requestContent) {
        const refs = new Set<string>();
        for (const mediaType of Object.values(requestContent)) {
          collectSchemaRefs(mediaType.schema, refs);
        }
        markUsage(usage, refs, "request");
      }

      const responses = op.responses as Record<string, Record<string, unknown>> | undefined;
      if (responses) {
        const refs = new Set<string>();
        for (const response of Object.values(responses)) {
          const responseContent = response.content as Record<string, Record<string, unknown>> | undefined;
          if (!responseContent) continue;
          for (const mediaType of Object.values(responseContent)) {
            collectSchemaRefs(mediaType.schema, refs);
          }
        }
        markUsage(usage, refs, "response");
      }
    }
  }

  return usage;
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

  let schemaUsage = new Map<string, Set<SchemaUsage>>();
  try {
    schemaUsage = collectOpenApiSchemaUsage(parseYaml(content));
  } catch {
    schemaUsage = new Map();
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
      const isEnumSchema = Array.isArray(schemaDef.enum);
      const usage = [...(schemaUsage.get(name) ?? new Set<SchemaUsage>())].sort();
      entities.push({
        name,
        kind: isEnumSchema ? "enum" : "schema",
        properties: isEnumSchema
          ? extractEnumProperties(schemaDef)
          : extractSchemaProperties(schemaDef),
        metadata: {
          openapiUsage: usage,
          requestSchema: usage.includes("request"),
          responseSchema: usage.includes("response"),
        },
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
