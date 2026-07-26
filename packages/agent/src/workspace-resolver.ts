import { readFile, stat } from "node:fs/promises";
import { join, dirname } from "node:path";
import fg from "fast-glob";
import YAML from "yaml";

export interface WorkspaceInfo {
  type: "npm" | "pnpm" | "none";
  root: string;
  packageDirs: string[];
}

/**
 * Resolve workspace package directories from pnpm-workspace.yaml or package.json workspaces.
 * Walks upward from cwd to find workspace root.
 */
export async function resolveWorkspaces(cwd: string): Promise<WorkspaceInfo> {
  // Try pnpm first, then npm
  const pnpmResult = await tryPnpmWorkspace(cwd);
  if (pnpmResult) return pnpmResult;

  const npmResult = await tryNpmWorkspace(cwd);
  if (npmResult) return npmResult;

  return { type: "none", root: cwd, packageDirs: [] };
}

async function tryPnpmWorkspace(cwd: string): Promise<WorkspaceInfo | null> {
  const filePath = await findFileUpward(cwd, "pnpm-workspace.yaml");
  if (!filePath) return null;

  const root = dirname(filePath);
  let content: string;
  try {
    content = await readFile(filePath, "utf-8");
  } catch {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = YAML.parse(content);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== "object" || !("packages" in parsed)) return null;
  const packages = (parsed as { packages: unknown }).packages;
  if (!Array.isArray(packages)) return null;

  const dirs = await resolveWorkspaceGlobs(root, packages);
  return { type: "pnpm", root, packageDirs: dirs };
}

async function tryNpmWorkspace(cwd: string): Promise<WorkspaceInfo | null> {
  const filePath = await findFileUpward(cwd, "package.json");
  if (!filePath) return null;

  const root = dirname(filePath);
  let content: string;
  try {
    content = await readFile(filePath, "utf-8");
  } catch {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== "object" || !("workspaces" in parsed)) return null;

  let workspaceGlobs: string[];
  const workspaces = (parsed as { workspaces: unknown }).workspaces;

  if (Array.isArray(workspaces)) {
    workspaceGlobs = workspaces;
  } else if (workspaces && typeof workspaces === "object" && "packages" in workspaces) {
    // Yarn workspaces format: { packages: [...] }
    const yarnPkgs = (workspaces as { packages: unknown }).packages;
    workspaceGlobs = Array.isArray(yarnPkgs) ? yarnPkgs : [];
  } else {
    return null;
  }

  const dirs = await resolveWorkspaceGlobs(root, workspaceGlobs);
  return { type: "npm", root, packageDirs: dirs };
}

async function isRepoBoundary(dir: string): Promise<boolean> {
  try {
    await stat(join(dir, ".git"));
    return true;
  } catch {
    return false;
  }
}

/**
 * Walk upward from start to find a file by name.
 * Returns the full path if found, null otherwise.
 * Stops at the nearest repository root (a directory containing `.git`) so the
 * search can't escape the project being scanned into an unrelated ancestor
 * directory — e.g. a project with no root package.json sitting inside some
 * other checkout should never pick up that checkout's manifest.
 */
async function findFileUpward(start: string, filename: string): Promise<string | null> {
  let dir = start;
  const root = "/";

  while (true) {
    const candidate = join(dir, filename);
    try {
      await readFile(candidate, "utf-8");
      return candidate;
    } catch {
      // Not found at this level
    }

    if (await isRepoBoundary(dir)) break;

    const parent = dirname(dir);
    if (parent === dir || dir === root) break;
    dir = parent;
  }

  return null;
}

/**
 * Resolve workspace glob patterns to actual directories.
 * Handles negation patterns (e.g., "!packages/excluded").
 */
async function resolveWorkspaceGlobs(root: string, globs: string[]): Promise<string[]> {
  // Separate inclusion and negation patterns
  const includeGlobs = globs
    .filter((g) => !g.startsWith("!"))
    .map((g) => g.replace(/\/\*$/, "")); // "packages/*" → "packages"
  const excludeGlobs = globs
    .filter((g) => g.startsWith("!"))
    .map((g) => g.slice(1).replace(/\/\*$/, ""));

  if (includeGlobs.length === 0) return [];

  // Use fast-glob to find matching directories
  const matches = await fg(
    includeGlobs.map((g) => g.includes("*") ? g : `${g}/*`),
    {
      cwd: root,
      onlyDirectories: true,
      absolute: true,
      ignore: ["**/node_modules/**", ...excludeGlobs],
    },
  );

  // Also include the glob parent directories themselves if they match actual package dirs
  // e.g., "packages/*" should resolve to "packages/foo", "packages/bar"
  return [...new Set(matches)].sort();
}
