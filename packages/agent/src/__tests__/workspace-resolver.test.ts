import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { resolveWorkspaces } from "../workspace-resolver.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const npmFixture = join(__dirname, "fixtures", "npm-workspace");
const pnpmFixture = join(__dirname, "fixtures", "pnpm-workspace");
const monorepoFixture = join(__dirname, "fixtures", "monorepo-project");

describe("workspace-resolver", () => {
  it("detects npm workspaces from package.json", async () => {
    const info = await resolveWorkspaces(npmFixture);

    expect(info.type).toBe("npm");
    expect(info.root).toBe(npmFixture);
    expect(info.packageDirs.length).toBeGreaterThanOrEqual(2);
    expect(info.packageDirs.some((d) => d.includes("backend"))).toBe(true);
    expect(info.packageDirs.some((d) => d.includes("frontend"))).toBe(true);
  });

  it("detects pnpm workspaces from pnpm-workspace.yaml", async () => {
    const info = await resolveWorkspaces(pnpmFixture);

    expect(info.type).toBe("pnpm");
    expect(info.root).toBe(pnpmFixture);
    expect(info.packageDirs.length).toBeGreaterThanOrEqual(2);
    expect(info.packageDirs.some((d) => d.includes("api"))).toBe(true);
    expect(info.packageDirs.some((d) => d.includes("web"))).toBe(true);
  });

  it("returns type 'none' for non-workspace project", async () => {
    const info = await resolveWorkspaces(monorepoFixture);

    expect(info.type).toBe("none");
    expect(info.packageDirs).toHaveLength(0);
  });

  it("returns absolute paths for package directories", async () => {
    const info = await resolveWorkspaces(npmFixture);

    for (const dir of info.packageDirs) {
      expect(dir.startsWith("/")).toBe(true);
    }
  });
});
