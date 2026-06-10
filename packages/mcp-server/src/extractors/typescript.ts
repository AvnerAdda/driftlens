import { readFile } from "node:fs/promises";
import { Project, SyntaxKind, Node } from "ts-morph";
import { z } from "zod";
import type {
  LayerState,
  Entity,
  Property,
  ExtractorError,
  Result,
} from "@driftlens/types";
import { ok, err } from "@driftlens/types";

const TS_TYPE_MAP: Record<string, string> = {
  string: "string",
  number: "number",
  boolean: "boolean",
  bigint: "bigint",
  object: "object",
  any: "object",
  unknown: "object",
};

function normalizeType(typeText: string): { type: string; nullable: boolean; isArray: boolean } {
  let text = typeText.trim();
  let isArray = false;

  // Detect outer array: (T)[] or T[]
  if (text.endsWith("[]")) {
    isArray = true;
    text = text.slice(0, -2);
    // Strip wrapping parens: (string | null)[] → string | null
    if (text.startsWith("(") && text.endsWith(")")) {
      text = text.slice(1, -1);
    }
  }

  // Detect Array<T> wrapper
  const arrayMatch = text.match(/^Array<(.+)>$/);
  if (arrayMatch) {
    isArray = true;
    text = arrayMatch[1];
  }

  // Handle union types with null/undefined: "string | null" → { type: "string", nullable: true }
  const parts = text
    .split("|")
    .map((p) => p.trim())
    .filter(Boolean);

  const nonNullParts = parts.filter(
    (p) => p !== "null" && p !== "undefined",
  );
  const nullable = parts.length !== nonNullParts.length;

  const coreType = nonNullParts.length === 1 ? nonNullParts[0] : nonNullParts.join(" | ");
  const normalized = TS_TYPE_MAP[coreType] ?? coreType;

  return { type: normalized, nullable, isArray };
}

function extractPropertyFromMember(
  name: string,
  typeText: string,
  isOptional: boolean,
): Property {
  const { type, nullable, isArray } = normalizeType(typeText);
  return {
    name,
    type,
    required: !isOptional && !nullable,
    metadata: {
      originalType: typeText,
      nullable,
      isArray,
    },
  };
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

  const entities: Entity[] = [];

  try {
    const project = new Project({ useInMemoryFileSystem: true });
    const sourceFile = project.createSourceFile("input.ts", content);

    // Extract exported interfaces
    for (const iface of sourceFile.getInterfaces()) {
      if (!iface.isExported()) continue;

      const properties: Property[] = [];
      for (const member of iface.getProperties()) {
        const typeNode = member.getTypeNode();
        const typeText = typeNode ? typeNode.getText() : member.getType().getText();
        properties.push(
          extractPropertyFromMember(
            member.getName(),
            typeText,
            member.hasQuestionToken(),
          ),
        );
      }

      entities.push({ name: iface.getName(), kind: "interface", properties });
    }

    // Extract exported type aliases (object types only)
    for (const typeAlias of sourceFile.getTypeAliases()) {
      if (!typeAlias.isExported()) continue;

      const typeNode = typeAlias.getTypeNode();
      if (!typeNode || !Node.isTypeLiteral(typeNode)) continue;

      const properties: Property[] = [];
      for (const member of typeNode.getProperties()) {
        const memberTypeNode = member.getTypeNode();
        const typeText = memberTypeNode ? memberTypeNode.getText() : member.getType().getText();
        properties.push(
          extractPropertyFromMember(
            member.getName(),
            typeText,
            member.hasQuestionToken(),
          ),
        );
      }

      entities.push({ name: typeAlias.getName(), kind: "type", properties });
    }

    // Extract exported enums
    for (const enumDecl of sourceFile.getEnums()) {
      if (!enumDecl.isExported()) continue;

      const properties: Property[] = [];
      for (const member of enumDecl.getMembers()) {
        properties.push({
          name: member.getName(),
          type: "enum_value",
          required: true,
          metadata: {},
        });
      }

      entities.push({ name: enumDecl.getName(), kind: "enum", properties });
    }
  } catch (e) {
    return err({
      code: "parse_error",
      message: e instanceof Error ? e.message : "Failed to parse TypeScript file",
      sourceFile: filePath,
      retryable: false,
    });
  }

  return ok({
    layer: "frontend",
    format: "typescript",
    sourceFile: filePath,
    extractedAt: new Date().toISOString(),
    entities,
    metadata: {},
  });
}

export const typescriptExtractor = {
  name: "extract_typescript_types",
  description: "Extract entities and properties from TypeScript type definitions",
  inputSchema: z.object({ filePath: z.string() }),
  handler,
} as const;

/** Convenience wrapper for direct use */
export async function extractTypeScript(filePath: string): Promise<Result<LayerState, ExtractorError>> {
  return handler({ filePath });
}
