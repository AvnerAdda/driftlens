import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { scan } from "../commands/scan.js";

const VALID_OPENAPI = `openapi: 3.0.0
info:
  title: T
  version: 1.0.0
paths: {}
components:
  schemas:
    User:
      type: object
      properties:
        id:
          type: string
`;

const MALFORMED_PRISMA = `model User {
  id Int @id
  this is not valid prisma syntax {{{
`;

describe("scan — extraction failures are visible checks", () => {
  let dir: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "driftlens-skip-test-"));
    await writeFile(join(dir, "openapi.yaml"), VALID_OPENAPI);
    await writeFile(join(dir, "schema.prisma"), MALFORMED_PRISMA);
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("records failed extractions in skippedChecks and exits 3 under --strict", async () => {
    const jsonOutput = join(dir, "report.json");
    const exitCode = await scan(dir, { quiet: true, strict: true, jsonOutput });

    // strict: a detected-but-unparseable stack is a skipped check, not a clean pass
    expect(exitCode).toBe(3);

    const report = JSON.parse(await readFile(jsonOutput, "utf-8")) as {
      errors: string[];
      skippedChecks: Array<{ check: string; reason: string }>;
    };
    expect(report.errors.length).toBeGreaterThanOrEqual(1);
    const extractSkips = report.skippedChecks.filter((c) => c.check.startsWith("extract:"));
    expect(extractSkips.length).toBeGreaterThanOrEqual(1);
    expect(extractSkips[0].reason).toBeTruthy();
  });

  it("exits 0 without --strict when only extraction failures occurred", async () => {
    const exitCode = await scan(dir, { quiet: true });
    expect(exitCode).toBe(0);
  });
});
