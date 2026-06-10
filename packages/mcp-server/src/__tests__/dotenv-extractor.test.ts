import { describe, expect, it } from "vitest";
import { extractDotenv } from "../extractors/dotenv.js";
import { fixture } from "./test-utils.js";

describe("extractDotenv", () => {
  it("extracts variables correctly", async () => {
    const result = await extractDotenv(fixture("simple-blog.env"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.layer).toBe("infrastructure");
    expect(result.data.format).toBe("dotenv");
    expect(result.data.entities).toHaveLength(1);

    const entity = result.data.entities[0];
    expect(entity.kind).toBe("env-config");
    expect(entity.properties).toHaveLength(5);

    const names = entity.properties.map((p) => p.name);
    expect(names).toContain("DATABASE_URL");
    expect(names).toContain("DB_PASSWORD");
    expect(names).toContain("NODE_ENV");
    expect(names).toContain("PORT");
    expect(names).toContain("REDIS_URL");
  });

  it("skips comments and blank lines", async () => {
    const result = await extractDotenv(fixture("simple-blog.env"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // Comments like "# Database" should not become properties
    const entity = result.data.entities[0];
    const commentProps = entity.properties.filter((p) => p.name.startsWith("#"));
    expect(commentProps).toHaveLength(0);
  });

  it("handles values with equals signs (splits on first =)", async () => {
    const result = await extractDotenv(fixture("simple-blog.env"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // DB_PASSWORD="my=secret=password" — the key should be just DB_PASSWORD
    const entity = result.data.entities[0];
    const dbPassword = entity.properties.find((p) => p.name === "DB_PASSWORD");
    expect(dbPassword).toBeDefined();
    expect(dbPassword!.type).toBe("string");
  });

  it("returns 0 entities for empty env file", async () => {
    const result = await extractDotenv(fixture("empty.env"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.entities).toHaveLength(0);
  });

  it("returns file_not_found for missing file", async () => {
    const result = await extractDotenv(fixture("nonexistent.env"));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("file_not_found");
  });

  it("populates sourceFile and extractedAt", async () => {
    const result = await extractDotenv(fixture("simple-blog.env"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.sourceFile).toContain("simple-blog.env");
    expect(result.data.extractedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("sets all variables as required strings", async () => {
    const result = await extractDotenv(fixture("simple-blog.env"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const entity = result.data.entities[0];
    for (const prop of entity.properties) {
      expect(prop.type).toBe("string");
      expect(prop.required).toBe(true);
    }
  });
});
