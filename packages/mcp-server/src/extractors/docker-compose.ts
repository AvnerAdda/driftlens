import { readFile } from "node:fs/promises";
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

function extractServiceProperties(
  serviceDef: Record<string, unknown>,
): Property[] {
  const properties: Property[] = [];

  // Image
  if (typeof serviceDef.image === "string") {
    properties.push({
      name: "image",
      type: "string",
      required: true,
      metadata: { value: serviceDef.image },
    });
  }

  // Environment variables
  const env = serviceDef.environment;
  if (Array.isArray(env)) {
    for (const entry of env) {
      if (typeof entry === "string") {
        const eqIdx = entry.indexOf("=");
        const name = eqIdx === -1 ? entry : entry.slice(0, eqIdx);
        properties.push({
          name,
          type: "env-var",
          required: true,
          metadata: {},
        });
      }
    }
  } else if (env && typeof env === "object") {
    for (const name of Object.keys(env as Record<string, unknown>)) {
      properties.push({
        name,
        type: "env-var",
        required: true,
        metadata: {},
      });
    }
  }

  // Ports
  const ports = serviceDef.ports;
  if (Array.isArray(ports)) {
    for (const port of ports) {
      const portStr = String(port);
      properties.push({
        name: portStr,
        type: "port",
        required: true,
        metadata: {},
      });
    }
  }

  // depends_on
  const dependsOn = serviceDef.depends_on;
  if (Array.isArray(dependsOn)) {
    for (const dep of dependsOn) {
      if (typeof dep === "string") {
        properties.push({
          name: dep,
          type: "dependency",
          required: true,
          metadata: {},
        });
      }
    }
  } else if (dependsOn && typeof dependsOn === "object") {
    for (const dep of Object.keys(dependsOn as Record<string, unknown>)) {
      properties.push({
        name: dep,
        type: "dependency",
        required: true,
        metadata: {},
      });
    }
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

  let doc: Record<string, unknown>;
  try {
    doc = parseYaml(content) as Record<string, unknown>;
  } catch (e) {
    return err({
      code: "parse_error",
      message: e instanceof Error ? e.message : "Failed to parse YAML",
      sourceFile: filePath,
      retryable: false,
    });
  }

  if (!doc || typeof doc !== "object") {
    return ok({
      layer: "infrastructure",
      format: "docker-compose",
      sourceFile: filePath,
      extractedAt: new Date().toISOString(),
      entities: [],
      metadata: {},
    });
  }

  const entities: Entity[] = [];

  // Support both Compose v1 (version + services) and v2 (just services)
  const services = doc.services as Record<string, Record<string, unknown>> | undefined;

  if (services && typeof services === "object") {
    for (const [name, serviceDef] of Object.entries(services)) {
      if (!serviceDef || typeof serviceDef !== "object") continue;
      entities.push({
        name,
        kind: "service",
        properties: extractServiceProperties(serviceDef),
      });
    }
  }

  return ok({
    layer: "infrastructure",
    format: "docker-compose",
    sourceFile: filePath,
    extractedAt: new Date().toISOString(),
    entities,
    metadata: {},
  });
}

export const dockerComposeExtractor = {
  name: "extract_docker_compose",
  description: "Extract services and configuration from a Docker Compose file",
  inputSchema: z.object({ filePath: z.string() }),
  handler,
} as const;

/** Convenience wrapper for direct use */
export async function extractDockerCompose(filePath: string): Promise<Result<LayerState, ExtractorError>> {
  return handler({ filePath });
}
