import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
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

  it("does not escape the project's repo boundary to find an unrelated ancestor's package.json", async () => {
    const tmpRoot = await mkdtemp(join(tmpdir(), "driftlens-boundary-"));
    try {
      // An unrelated ancestor project that happens to declare workspaces —
      // simulates DriftLens's own repo (or any other checkout) sitting above
      // the target project on disk.
      await writeFile(
        join(tmpRoot, "package.json"),
        JSON.stringify({ name: "unrelated-ancestor", workspaces: ["packages/*"] }),
      );

      // The actual target project: its own repo root (marked by .git), with
      // no package.json of its own — mirrors invoicerr's real layout.
      const targetRoot = join(tmpRoot, "target-project");
      await mkdir(join(targetRoot, ".git"), { recursive: true });
      const nestedDir = join(targetRoot, "src", "deep");
      await mkdir(nestedDir, { recursive: true });

      const info = await resolveWorkspaces(nestedDir);

      expect(info.type).toBe("none");
      expect(info.packageDirs).toHaveLength(0);
    } finally {
      await rm(tmpRoot, { recursive: true, force: true });
    }
  });
});
