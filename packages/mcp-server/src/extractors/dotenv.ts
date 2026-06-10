import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { z } from "zod";
import type {
  LayerState,
  Property,
  ExtractorError,
  Result,
} from "@driftlens/types";
import { ok, err } from "@driftlens/types";

function parseDotenv(content: string): Property[] {
  const properties: Property[] = [];

  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;

    const name = trimmed.slice(0, eqIdx).trim();
    if (!name) continue;

    let value = trimmed.slice(eqIdx + 1).trim();
    // Strip surrounding quotes
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }

    properties.push({
      name,
      type: "string",
      required: true,
      metadata: {},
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

  const properties = parseDotenv(content);
  const entities = properties.length > 0
    ? [{ name: basename(filePath), kind: "env-config", properties }]
    : [];

  return ok({
    layer: "infrastructure",
    format: "dotenv",
    sourceFile: filePath,
    extractedAt: new Date().toISOString(),
    entities,
    metadata: {},
  });
}

export const dotenvExtractor = {
  name: "extract_dotenv",
  description: "Extract environment variable definitions from a .env file",
  inputSchema: z.object({ filePath: z.string() }),
  handler,
} as const;

/** Convenience wrapper for direct use */
export async function extractDotenv(filePath: string): Promise<Result<LayerState, ExtractorError>> {
  return handler({ filePath });
}
