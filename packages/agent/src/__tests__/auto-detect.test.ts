import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { autoDetectStacks } from "../auto-detect.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const npmFixture = join(__dirname, "fixtures", "npm-workspace");
const monorepoFixture = join(__dirname, "fixtures", "monorepo-project");
const singlePackageFixture = join(__dirname, "fixtures", "single-package-root-prisma");

describe("autoDetectStacks", () => {
  it("discovers files in npm workspace via workspace resolution", async () => {
    const stacks = await autoDetectStacks(npmFixture);

    const names = stacks.map((s) => s.name);
    // Should find prisma in packages/backend and typescript in packages/frontend
    expect(names).toContain("prisma");
    expect(names).toContain("typescript");
    expect(names).toContain("docker-compose");
    expect(stacks.filter((stack) => stack.name === "prisma")).toHaveLength(1);
    expect(stacks.filter((stack) => stack.name === "typescript")).toHaveLength(1);
  });

  it("discovers files in a monorepo via glob fallback", async () => {
    const stacks = await autoDetectStacks(monorepoFixture);

    const names = stacks.map((s) => s.name);
    expect(names).toContain("prisma");
    expect(names).toContain("openapi");
    expect(names).toContain("typescript");
    expect(names).toContain("zod");
  });

  it("respects config include patterns", async () => {
    const stacks = await autoDetectStacks(monorepoFixture, {
      include: ["packages/backend/prisma/schema.prisma"],
    });

    expect(stacks).toHaveLength(1);
    expect(stacks[0].name).toBe("prisma");
  });

  it("does not stop at a root-level marker — still finds nested files in a single-package project", async () => {
    const stacks = await autoDetectStacks(singlePackageFixture);

    const names = stacks.map((s) => s.name);
    expect(names).toContain("prisma");
    expect(names).toContain("zod");
  });

  it("respects config ignore patterns", async () => {
    const stacks = await autoDetectStacks(monorepoFixture, {
      ignore: ["**/openapi*"],
    });

    const names = stacks.map((s) => s.name);
    expect(names).not.toContain("openapi");
  });
});
