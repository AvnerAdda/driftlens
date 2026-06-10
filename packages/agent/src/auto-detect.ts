import { access } from "node:fs/promises";
import { join } from "node:path";
import { discoverFiles } from "./file-discovery.js";
import { resolveWorkspaces } from "./workspace-resolver.js";

export interface DetectedStack {
  name: string;
  filePath: string;
}

const STACK_MARKERS: Array<{
  name: string;
  patterns: string[];
}> = [
  {
    name: "prisma",
    patterns: ["prisma/schema.prisma", "schema.prisma"],
  },
  {
    name: "openapi",
    patterns: [
      "openapi.yaml",
      "openapi.yml",
      "openapi.json",
      "swagger.yaml",
      "swagger.yml",
      "swagger.json",
    ],
  },
  {
    name: "typescript",
    patterns: [
      "src/types/index.ts",
      "src/types.ts",
      "types/index.ts",
      "types.ts",
    ],
  },
  {
    name: "zod",
    patterns: [
      "src/schemas/index.ts",
      "src/schemas.ts",
      "schemas/index.ts",
    ],
  },
  {
    name: "docker-compose",
    patterns: [
      "docker-compose.yml",
      "docker-compose.yaml",
      "compose.yml",
      "compose.yaml",
    ],
  },
  {
    name: "dotenv",
    patterns: [
      ".env",
      ".env.example",
      ".env.local",
    ],
  },
];

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Root-level fast fallback: checks for stack files at known paths relative to cwd.
 */
async function rootLevelDetect(cwd: string): Promise<DetectedStack[]> {
  const detected: DetectedStack[] = [];

  for (const marker of STACK_MARKERS) {
    for (const pattern of marker.patterns) {
      const fullPath = join(cwd, pattern);
      if (await fileExists(fullPath)) {
        detected.push({ name: marker.name, filePath: fullPath });
        break;
      }
    }
  }

  return detected;
}

export interface AutoDetectOptions {
  include?: string[];
  ignore?: string[];
}

/**
 * Auto-detect stacks.
 * Strategy:
 * 1. If config provides include/ignore patterns, use glob-based discovery
 * 2. Try root-level detection (fast path for simple projects)
 * 3. Check for workspace configuration (pnpm/npm), search within workspace dirs
 * 4. Fall back to recursive glob discovery
 */
export async function autoDetectStacks(
  cwd: string,
  options?: AutoDetectOptions,
): Promise<DetectedStack[]> {
  // 1. Config-driven discovery
  if (options?.include?.length || options?.ignore?.length) {
    return discoverFiles({
      cwd,
      include: options?.include,
      ignore: options?.ignore,
    });
  }

  // 2. Check for workspace configuration — if found, use workspace-aware discovery
  const workspace = await resolveWorkspaces(cwd);
  if (workspace.type !== "none" && workspace.packageDirs.length > 0) {
    // A single recursive pass from the workspace root already traverses package dirs.
    const workspaceFiles = await discoverFiles({ cwd: workspace.root });
    if (workspaceFiles.length > 0) {
      return workspaceFiles;
    }
  }

  // 3. Root-level detection (fast path for simple projects)
  const rootDetected = await rootLevelDetect(cwd);
  const hasSchemaOrCodeLayers = rootDetected.some(
    (s) => s.name === "prisma" || s.name === "openapi" || s.name === "typescript" || s.name === "zod",
  );

  // If root-level found schema/code layers, it's a simple project — return as-is
  if (rootDetected.length > 0 && hasSchemaOrCodeLayers) {
    return rootDetected;
  }

  // 4. Glob-based discovery (merges with any root-level infra results)
  const discovered = await discoverFiles({ cwd });
  if (discovered.length > 0) {
    // Merge root-level results with glob results, deduplicating
    const seen = new Set(discovered.map((d) => d.filePath));
    const merged = [...discovered];
    for (const r of rootDetected) {
      if (!seen.has(r.filePath)) {
        merged.push(r);
      }
    }
    return merged;
  }

  return rootDetected;
}
