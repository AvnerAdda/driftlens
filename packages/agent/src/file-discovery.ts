import { readFile } from "node:fs/promises";
import { dirname, relative } from "node:path";
import fg from "fast-glob";

export interface DiscoveryOptions {
  cwd: string;
  include?: string[];
  ignore?: string[];
}

export interface DiscoveredFile {
  /** Stack type name (e.g., "prisma", "openapi", "zod") */
  name: string;
  /** Absolute or cwd-relative file path */
  filePath: string;
  /** Canonical score — higher = more likely to be the primary file */
  score?: number;
}

export const DISCOVERY_PATTERNS: Record<string, string[]> = {
  prisma: ["**/schema.prisma", "**/prisma/schema.prisma", "**/prisma/*.prisma", "**/schema/*.prisma"],
  openapi: [
    "**/openapi.yaml",
    "**/openapi.yml",
    "**/openapi.json",
    "**/swagger.yaml",
    "**/swagger.yml",
    "**/swagger.json",
  ],
  typescript: [
    "**/src/types/index.ts",
    "**/src/types.ts",
    "**/types/index.ts",
  ],
  zod: [
    "**/src/schemas/index.ts",
    "**/src/schemas.ts",
    "**/schemas/index.ts",
    "**/schemas/**/*.ts",
    "**/validation/**/*.ts",
    "**/validations/**/*.ts",
    "**/actions/**/schema.ts",
    "**/actions/**/schemas.ts",
    "**/types/**/*.ts",
    "**/*.schema.ts",
    "**/*.schemas.ts",
    "**/*schema.ts",
    "**/*schemas.ts",
  ],
  "docker-compose": [
    "**/docker-compose.yml",
    "**/docker-compose.yaml",
    "**/compose.yml",
    "**/compose.yaml",
  ],
  dotenv: ["**/.env", "**/.env.example"],
};

const DEFAULT_IGNORE = [
  "**/node_modules/**",
  "**/dist/**",
  "**/build/**",
  "**/.next/**",
  "**/.git/**",
  "**/.turbo/**",
  "**/coverage/**",
];

/** Path segments that indicate example/test/demo files — penalized heavily */
const PENALTY_SEGMENTS = [
  "example", "examples",
  "demo", "demos",
  "test", "tests", "__tests__",
  "fixture", "fixtures",
  "sample", "samples",
  "template", "templates",
  "mock", "mocks",
  "stub", "stubs",
  "reference", "references",
];

const ZOD_ENTRYPOINT_SUFFIXES = [
  "src/schemas/index.ts",
  "src/schemas.ts",
  "schemas/index.ts",
];

const ZOD_CONTENT_PATTERNS = [
  /from\s+["']zod(?:\/v\d+)?["']/,
  /import\s+[^;]*["']zod(?:\/v\d+)?["']/,
  /\bz\.(object|enum|union|discriminatedUnion|array|record|tuple|string|number|boolean|date|nativeEnum|literal)\s*\(/,
];

function expandIncludePatterns(include: string[]): string[] {
  return include.flatMap((pattern) => {
    const trimmed = pattern.replace(/\/$/, "");
    const hasGlob = /[*?[\]{}()!+@]/.test(trimmed);
    if (hasGlob) return [pattern];
    const lastSegment = trimmed.split("/").at(-1) ?? "";
    if (lastSegment.includes(".")) return [trimmed];
    return [trimmed, `${trimmed}/**`];
  });
}

async function isZodCandidate(filePath: string, cwd: string): Promise<boolean> {
  const relativePath = relative(cwd, filePath).replaceAll("\\", "/").toLowerCase();
  if (ZOD_ENTRYPOINT_SUFFIXES.some((suffix) => relativePath.endsWith(suffix))) {
    return true;
  }

  try {
    const content = await readFile(filePath, "utf-8");
    return ZOD_CONTENT_PATTERNS.some((pattern) => pattern.test(content));
  } catch {
    return false;
  }
}

/**
 * Score a discovered file for canonical selection.
 * Higher score = more likely to be the primary/production file.
 */
async function scoreFile(file: DiscoveredFile, cwd: string): Promise<number> {
  let score = 0;
  const relativePath = file.filePath.replace(cwd, "").toLowerCase();
  const segments = relativePath.split("/").filter(Boolean);

  // Default location bonus
  if (relativePath.includes("/prisma/schema.prisma") && segments.length <= 3) {
    score += 50;
  }

  // Penalty for example/test/demo/reference paths
  for (const segment of segments) {
    if (PENALTY_SEGMENTS.includes(segment)) {
      score -= 50;
      break;
    }
  }

  // Depth penalty — deeper files are less likely to be canonical
  if (segments.length > 3) {
    score -= (segments.length - 3) * 5;
  }

  // Content-based scoring for Prisma files
  if (file.name === "prisma") {
    try {
      const content = await readFile(file.filePath, "utf-8");
      // Count model declarations
      const modelCount = (content.match(/^model\s+/gm) ?? []).length;
      score += modelCount * 3; // Each model adds weight

      // Has generator block
      if (/^generator\s+/m.test(content)) score += 20;
      // Has datasource block
      if (/^datasource\s+/m.test(content)) score += 20;
    } catch {
      // Can't read — penalize slightly
      score -= 10;
    }
  }

  return score;
}

/**
 * Select canonical files per stack type.
 * When multiple files exist for the same stack, pick the highest-scored one.
 * For stacks where multiple files are meaningful (e.g., multiple OpenAPI specs),
 * keep all but sort by score.
 */
async function selectCanonical(
  files: DiscoveredFile[],
  cwd: string,
): Promise<DiscoveredFile[]> {
  // Group by stack name
  const groups = new Map<string, DiscoveredFile[]>();
  for (const f of files) {
    if (!groups.has(f.name)) groups.set(f.name, []);
    groups.get(f.name)!.push(f);
  }

  const result: DiscoveredFile[] = [];

  for (const [name, group] of groups) {
    if (group.length === 1) {
      result.push(group[0]);
      continue;
    }

    // Score all candidates
    const scored = await Promise.all(
      group.map(async (f) => ({
        ...f,
        score: await scoreFile(f, cwd),
      })),
    );
    scored.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));

    if (name === "prisma") {
      // Detect multi-file Prisma schema (prismaSchemaFolder):
      // If multiple .prisma files share a directory, pass the directory path
      // so the extractor concatenates them.
      const dirGroups = new Map<string, DiscoveredFile[]>();
      for (const f of scored) {
        const dir = dirname(f.filePath);
        if (!dirGroups.has(dir)) dirGroups.set(dir, []);
        dirGroups.get(dir)!.push(f);
      }

      // Find the directory with the most .prisma files — that's the canonical schema dir
      let bestDir = "";
      let bestCount = 0;
      for (const [dir, files] of dirGroups) {
        if (files.length > bestCount) {
          bestCount = files.length;
          bestDir = dir;
        }
      }

      if (bestCount > 1) {
        // Multi-file schema: pass the directory path
        result.push({ name: "prisma", filePath: bestDir });
      } else {
        // Single canonical file
        result.push(scored[0]);
      }
    } else {
      // For other stacks (e.g., OpenAPI v1/v2), keep all but sorted by score
      result.push(...scored);
    }
  }

  return result;
}

/**
 * Discover stack files using glob-based search.
 * Handles monorepo structures by searching recursively with smart ignore patterns.
 * Applies canonical file selection to avoid demo/example file noise.
 */
export async function discoverFiles(
  options: DiscoveryOptions,
): Promise<DiscoveredFile[]> {
  const { cwd, include, ignore } = options;

  const ignorePatterns = [...DEFAULT_IGNORE, ...(ignore ?? [])];
  const discovered: DiscoveredFile[] = [];
  const seen = new Set<string>();

  const includeSet = include?.length
    ? new Set(
      await fg(expandIncludePatterns(include), {
        cwd,
        ignore: ignorePatterns,
        absolute: true,
        dot: true,
        onlyFiles: true,
      }),
    )
    : undefined;

  for (const [name, patterns] of Object.entries(DISCOVERY_PATTERNS)) {
    const matches = await fg(patterns, {
      cwd,
      ignore: ignorePatterns,
      absolute: true,
      dot: true,
      onlyFiles: true,
    });

    for (const filePath of matches) {
      if (includeSet && !includeSet.has(filePath)) continue;
      if (name === "zod" && !(await isZodCandidate(filePath, cwd))) continue;
      if (seen.has(filePath)) continue;
      seen.add(filePath);
      discovered.push({ name, filePath });
    }
  }

  // Apply canonical file selection
  return selectCanonical(discovered, cwd);
}
