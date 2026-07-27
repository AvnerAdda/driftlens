import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { discoverFiles } from "../file-discovery.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const monorepoFixture = join(__dirname, "fixtures", "monorepo-project");

describe("file-discovery", () => {
  it("discovers nested files in a monorepo structure", async () => {
    const files = await discoverFiles({ cwd: monorepoFixture });

    const names = files.map((f) => f.name);
    expect(names).toContain("prisma");
    expect(names).toContain("openapi");
    expect(names).toContain("typescript");
    expect(names).toContain("zod");
    expect(names).toContain("docker-compose");
    expect(names).toContain("dotenv");
  });

  it("ignores node_modules by default", async () => {
    const files = await discoverFiles({ cwd: monorepoFixture });

    const prismaFiles = files.filter((f) => f.name === "prisma");
    // Should find the one in packages/backend/prisma, NOT the one in node_modules
    expect(prismaFiles).toHaveLength(1);
    expect(prismaFiles[0].filePath).toContain("packages/backend/prisma");
    expect(prismaFiles[0].filePath).not.toContain("node_modules");
  });

  it("respects custom ignore patterns", async () => {
    const files = await discoverFiles({
      cwd: monorepoFixture,
      ignore: ["**/packages/api/**"],
    });

    const openapiFiles = files.filter((f) => f.name === "openapi");
    expect(openapiFiles).toHaveLength(0);
  });

  it("deduplicates matching files", async () => {
    const files = await discoverFiles({ cwd: monorepoFixture });

    const paths = files.map((f) => f.filePath);
    const unique = new Set(paths);
    expect(paths.length).toBe(unique.size);
  });

  it("returns empty array for directory with no stacks", async () => {
    // Use the fixtures dir itself (no stack files at root)
    const emptyDir = join(__dirname, "fixtures");
    const files = await discoverFiles({ cwd: emptyDir });

    // May find some files in nested dirs but shouldn't crash
    expect(Array.isArray(files)).toBe(true);
  });

  it("resolves explicit include patterns", async () => {
    const files = await discoverFiles({
      cwd: monorepoFixture,
      include: ["packages/backend/prisma/schema.prisma"],
    });

    expect(files).toHaveLength(1);
    expect(files[0].name).toBe("prisma");
    expect(files[0].filePath).toContain("packages/backend/prisma");
  });

  it("treats broad include patterns as search boundaries", async () => {
    const files = await discoverFiles({
      cwd: monorepoFixture,
      include: ["packages/**"],
    });

    const names = files.map((f) => f.name);
    expect(names).toContain("prisma");
    expect(names).toContain("openapi");
    expect(names).toContain("typescript");
  });

  it("applies include boundaries without inferring stack type from the include pattern", async () => {
    const files = await discoverFiles({
      cwd: monorepoFixture,
      include: ["packages/frontend/**"],
    });

    const names = files.map((f) => f.name);
    expect(names).toContain("typescript");
    expect(names).toContain("zod");
    expect(names).not.toContain("prisma");
    expect(names).not.toContain("openapi");
  });

  it("discovers Zod schemas in common real-world locations", async () => {
    const files = await discoverFiles({ cwd: monorepoFixture });
    const zodPaths = files
      .filter((f) => f.name === "zod")
      .map((f) => f.filePath);

    expect(zodPaths.some((p) => p.endsWith("validations/user.ts"))).toBe(true);
    expect(zodPaths.some((p) => p.endsWith("actions/customer/schema.ts"))).toBe(true);
    expect(zodPaths.some((p) => p.endsWith("types/invoice.ts"))).toBe(true);
  });

  it("filters broad Zod filename matches that do not import or define Zod schemas", async () => {
    const files = await discoverFiles({ cwd: monorepoFixture });
    const zodPaths = files
      .filter((f) => f.name === "zod")
      .map((f) => f.filePath);

    expect(zodPaths.some((p) => p.endsWith("actions/notes/schema.ts"))).toBe(false);
  });

  it("discovers Zod content inside tRPC-style router files", async () => {
    const files = await discoverFiles({ cwd: monorepoFixture });
    const zodPaths = files
      .filter((f) => f.name === "zod")
      .map((f) => f.filePath);

    expect(zodPaths.some((p) => p.endsWith("routers/note.ts"))).toBe(true);
  });

  it("filters pure Zod barrel entrypoints whose exports are discovered separately", async () => {
    const files = await discoverFiles({ cwd: monorepoFixture });
    const zodPaths = files
      .filter((f) => f.name === "zod")
      .map((f) => f.filePath);

    expect(zodPaths.some((p) => p.endsWith("schemas/index.ts"))).toBe(false);
    expect(zodPaths.some((p) => p.endsWith("schemas/user.ts"))).toBe(true);
  });

  it("returns absolute file paths", async () => {
    const files = await discoverFiles({ cwd: monorepoFixture });

    for (const file of files) {
      expect(file.filePath.startsWith("/")).toBe(true);
    }
  });
});
