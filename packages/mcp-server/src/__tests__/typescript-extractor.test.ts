import { describe, expect, it } from "vitest";
import { extractTypeScript } from "../extractors/typescript.js";
import { fixture } from "./test-utils.js";

describe("extractTypeScript", () => {
  it("extracts interfaces, properties, types, and required flags", async () => {
    const result = await extractTypeScript(fixture("simple-blog-types.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.layer).toBe("frontend");
    expect(result.data.format).toBe("typescript");

    // 1 enum + 2 interfaces = 3 entities
    expect(result.data.entities).toHaveLength(3);

    const user = result.data.entities.find((e) => e.name === "User");
    expect(user).toBeDefined();
    expect(user!.kind).toBe("interface");

    // User has: id, email, name, role = 4 properties
    expect(user!.properties).toHaveLength(4);

    const emailProp = user!.properties.find((p) => p.name === "email");
    expect(emailProp).toBeDefined();
    expect(emailProp!.type).toBe("string");
    expect(emailProp!.required).toBe(true);

    const idProp = user!.properties.find((p) => p.name === "id");
    expect(idProp!.type).toBe("number");
    expect(idProp!.required).toBe(true);
  });

  it("populates sourceFile, extractedAt, and metadata", async () => {
    const result = await extractTypeScript(fixture("simple-blog-types.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.sourceFile).toContain("simple-blog-types.ts");
    expect(result.data.extractedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(result.data.metadata).toBeDefined();
  });

  it("extracts enum blocks as entities", async () => {
    const result = await extractTypeScript(fixture("simple-blog-types.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const role = result.data.entities.find((e) => e.name === "Role");
    expect(role).toBeDefined();
    expect(role!.kind).toBe("enum");
    expect(role!.properties).toHaveLength(3);
    expect(role!.properties.map((p) => p.name)).toEqual([
      "USER",
      "ADMIN",
      "MODERATOR",
    ]);
  });

  it("marks optional properties as not required", async () => {
    const result = await extractTypeScript(fixture("simple-blog-types.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const user = result.data.entities.find((e) => e.name === "User");
    const nameProp = user!.properties.find((p) => p.name === "name");
    expect(nameProp).toBeDefined();
    expect(nameProp!.required).toBe(false);
  });

  it("handles nullable union types", async () => {
    const result = await extractTypeScript(fixture("drifted-blog-types.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const post = result.data.entities.find((e) => e.name === "Post");
    const contentProp = post!.properties.find((p) => p.name === "content");
    expect(contentProp).toBeDefined();
    expect(contentProp!.type).toBe("string");
    expect(contentProp!.metadata.nullable).toBe(true);
  });

  it("detects array types (string[] and Array<number>)", async () => {
    const result = await extractTypeScript(fixture("drifted-blog-types.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const post = result.data.entities.find((e) => e.name === "Post");
    expect(post).toBeDefined();

    const tagsProp = post!.properties.find((p) => p.name === "tags");
    expect(tagsProp!.type).toBe("string");
    expect(tagsProp!.metadata.isArray).toBe(true);

    const scoresProp = post!.properties.find((p) => p.name === "scores");
    expect(scoresProp!.type).toBe("number");
    expect(scoresProp!.metadata.isArray).toBe(true);

    const nullableTagsProp = post!.properties.find((p) => p.name === "nullableTags");
    expect(nullableTagsProp!.type).toBe("string");
    expect(nullableTagsProp!.metadata.isArray).toBe(true);
    expect(nullableTagsProp!.metadata.nullable).toBe(true);
  });

  it("returns 0 entities for an empty file", async () => {
    const result = await extractTypeScript(fixture("empty-types.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.entities).toHaveLength(0);
  });

  it("returns file_not_found for missing file", async () => {
    const result = await extractTypeScript(fixture("nonexistent.ts"));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("file_not_found");
  });
});
