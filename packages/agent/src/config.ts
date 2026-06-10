import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Config, Result } from "@driftlens/types";
import { ok, err, ConfigSchema } from "@driftlens/types";

export interface ConfigError {
  code: "parse_error" | "validation_error";
  message: string;
  filePath: string;
}

export interface ResolvedConfig {
  rules: Record<string, "error" | "warn" | "off">;
  files: { include: string[]; ignore: string[] };
}

const CONFIG_FILENAMES = ["driftlens.json", ".driftlensrc.json"];

function stripJsoncComments(text: string): string {
  // Strip single-line comments (// ...) and multi-line comments (/* ... */)
  // while preserving strings
  let result = "";
  let i = 0;
  let inString = false;
  let stringChar = "";

  while (i < text.length) {
    if (inString) {
      if (text[i] === "\\" && i + 1 < text.length) {
        result += text[i] + text[i + 1];
        i += 2;
        continue;
      }
      if (text[i] === stringChar) {
        inString = false;
      }
      result += text[i];
      i++;
    } else {
      if (text[i] === '"') {
        inString = true;
        stringChar = '"';
        result += text[i];
        i++;
      } else if (text[i] === "/" && i + 1 < text.length && text[i + 1] === "/") {
        // Single-line comment — skip to end of line
        while (i < text.length && text[i] !== "\n") i++;
      } else if (text[i] === "/" && i + 1 < text.length && text[i + 1] === "*") {
        // Multi-line comment — skip to */
        i += 2;
        while (i + 1 < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++;
        i += 2; // skip */
      } else {
        result += text[i];
        i++;
      }
    }
  }

  return result;
}

export async function loadConfig(cwd: string): Promise<Result<Config | null, ConfigError>> {
  for (const filename of CONFIG_FILENAMES) {
    const filePath = join(cwd, filename);
    let content: string;
    try {
      content = await readFile(filePath, "utf-8");
    } catch {
      continue; // File not found, try next
    }

    let stripped: string;
    try {
      stripped = stripJsoncComments(content);
    } catch {
      return err({
        code: "parse_error",
        message: `Failed to strip comments from ${filename}`,
        filePath,
      });
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(stripped);
    } catch (e) {
      return err({
        code: "parse_error",
        message: e instanceof Error ? e.message : `Failed to parse ${filename}`,
        filePath,
      });
    }

    const validation = ConfigSchema.safeParse(parsed);
    if (!validation.success) {
      return err({
        code: "validation_error",
        message: validation.error.issues.map((i) => i.message).join("; "),
        filePath,
      });
    }

    return ok(validation.data);
  }

  // No config file found — that's fine
  return ok(null);
}

export function resolveConfig(config: Config | null): ResolvedConfig {
  return {
    rules: config?.rules ?? {},
    files: {
      include: config?.files?.include ?? [],
      ignore: config?.files?.ignore ?? [],
    },
  };
}
