import { describe, expect, it, beforeEach } from "vitest";
import { tmpdir } from "node:os";
import { mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { scanInlineSuppressions } from "../inline-suppressions.js";

describe("inline-suppressions", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await mkdtemp(join(tmpdir(), "driftlens-inline-"));
  });

  it("extracts single-line comment annotations", async () => {
    const file = join(tmpDir, "schema.prisma");
    await writeFile(file, `
// driftlens-ignore: DB003 -- Intentionally excluded
model User {
  id Int @id
}
`);
    const result = await scanInlineSuppressions([file]);
    expect(result).toHaveLength(1);
    expect(result[0].ruleId).toBe("DB003");
    expect(result[0].reason).toBe("Intentionally excluded");
    expect(result[0].filePath).toBe(file);
  });

  it("extracts annotations without reason", async () => {
    const file = join(tmpDir, "types.ts");
    await writeFile(file, `
// driftlens-ignore: API001
export interface User { id: number; }
`);
    const result = await scanInlineSuppressions([file]);
    expect(result).toHaveLength(1);
    expect(result[0].ruleId).toBe("API001");
    expect(result[0].reason).toBeUndefined();
  });

  it("extracts multiple annotations from one file", async () => {
    const file = join(tmpDir, "schema.ts");
    await writeFile(file, `
// driftlens-ignore: DB003 -- Missing from API
// driftlens-ignore: DB005 -- Enum is correct
export const schema = {};
`);
    const result = await scanInlineSuppressions([file]);
    expect(result).toHaveLength(2);
    expect(result.map((r) => r.ruleId).sort()).toEqual(["DB003", "DB005"]);
  });

  it("scans across multiple files", async () => {
    const file1 = join(tmpDir, "a.ts");
    const file2 = join(tmpDir, "b.ts");
    await writeFile(file1, "// driftlens-ignore: DB001\n");
    await writeFile(file2, "// driftlens-ignore: API002\n");

    const result = await scanInlineSuppressions([file1, file2]);
    expect(result).toHaveLength(2);
  });

  it("ignores malformed annotations", async () => {
    const file = join(tmpDir, "bad.ts");
    await writeFile(file, `
// driftlens-ignore
// not a driftlens thing
// driftlens-ignore: DB003
`);
    const result = await scanInlineSuppressions([file]);
    expect(result).toHaveLength(1);
    expect(result[0].ruleId).toBe("DB003");
  });

  it("returns empty for files with no annotations", async () => {
    const file = join(tmpDir, "clean.ts");
    await writeFile(file, "export const x = 1;\n");

    const result = await scanInlineSuppressions([file]);
    expect(result).toHaveLength(0);
  });

  it("skips non-existent files without error", async () => {
    const result = await scanInlineSuppressions(["/nonexistent/file.ts"]);
    expect(result).toHaveLength(0);
  });

  it("handles block comment syntax", async () => {
    const file = join(tmpDir, "block.ts");
    await writeFile(file, `/* driftlens-ignore: DB002 -- nullable ok */\n`);

    const result = await scanInlineSuppressions([file]);
    expect(result).toHaveLength(1);
    expect(result[0].ruleId).toBe("DB002");
    expect(result[0].reason).toBe("nullable ok");
  });
});
