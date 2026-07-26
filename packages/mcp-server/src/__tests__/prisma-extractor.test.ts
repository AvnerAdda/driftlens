import { describe, expect, it } from "vitest";
import { extractPrisma } from "../extractors/prisma.js";
import { fixture } from "./test-utils.js";

describe("extractPrisma", () => {
  it("extracts models, fields, types, and required flags from a valid schema", async () => {
    const result = await extractPrisma(fixture("simple-blog.prisma"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.layer).toBe("database");
    expect(result.data.format).toBe("prisma");

    // 2 models + 1 enum = 3 entities
    expect(result.data.entities).toHaveLength(3);

    const user = result.data.entities.find((e) => e.name === "User");
    expect(user).toBeDefined();
    expect(user!.kind).toBe("table");

    // User has: id, email, name, posts, role = 5 fields
    expect(user!.properties).toHaveLength(5);

    const emailProp = user!.properties.find((p) => p.name === "email");
    expect(emailProp).toBeDefined();
    expect(emailProp!.type).toBe("string");
    expect(emailProp!.required).toBe(true);
    expect(emailProp!.metadata.isUnique).toBe(true);

    const nameProp = user!.properties.find((p) => p.name === "name");
    expect(nameProp).toBeDefined();
    expect(nameProp!.required).toBe(false);

    const idProp = user!.properties.find((p) => p.name === "id");
    expect(idProp!.type).toBe("integer");
    expect(idProp!.metadata.isId).toBe(true);
  });

  it("populates sourceFile, extractedAt, and metadata", async () => {
    const result = await extractPrisma(fixture("simple-blog.prisma"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.sourceFile).toContain("simple-blog.prisma");
    expect(result.data.extractedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(result.data.metadata).toBeDefined();
  });

  it("extracts enum blocks as entities", async () => {
    const result = await extractPrisma(fixture("simple-blog.prisma"));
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

  it("marks relation fields", async () => {
    const result = await extractPrisma(fixture("simple-blog.prisma"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const post = result.data.entities.find((e) => e.name === "Post");
    const authorProp = post!.properties.find((p) => p.name === "author");
    expect(authorProp!.metadata.isRelation).toBe(true);

    const user = result.data.entities.find((e) => e.name === "User");
    const postsProp = user!.properties.find((p) => p.name === "posts");
    expect(postsProp!.metadata.isArray).toBe(true);
  });

  it("does not mark enum-typed fields as relations", async () => {
    const result = await extractPrisma(fixture("simple-blog.prisma"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const user = result.data.entities.find((e) => e.name === "User");
    const roleProp = user!.properties.find((p) => p.name === "role");
    expect(roleProp!.type).toBe("Role");
    expect(roleProp!.metadata.isRelation).toBe(false);
    expect(roleProp!.metadata.isRelationScalar).toBe(false);
  });

  it("marks relation scalar fields referenced by @relation(fields)", async () => {
    const result = await extractPrisma(fixture("simple-blog.prisma"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const post = result.data.entities.find((e) => e.name === "Post");
    const authorIdProp = post!.properties.find((p) => p.name === "authorId");
    expect(authorIdProp!.metadata.isRelation).toBe(false);
    expect(authorIdProp!.metadata.isRelationScalar).toBe(true);
    expect(authorIdProp!.metadata.relationName).toBe("author");

    const idProp = post!.properties.find((p) => p.name === "id");
    expect(idProp!.metadata.isRelationScalar).toBe(false);
  });

  it("returns 0 entities for an empty schema", async () => {
    const result = await extractPrisma(fixture("empty.prisma"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.entities).toHaveLength(0);
  });

  it("returns parse_error for malformed schema", async () => {
    const result = await extractPrisma(fixture("malformed.prisma"));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("parse_error");
  });

  it("recursively reads multi-file schema directories and skips migrations", async () => {
    const result = await extractPrisma(fixture("multi-file-prisma"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.entities.map((e) => e.name)).toEqual(
      expect.arrayContaining(["User", "Post", "Role"]),
    );
    expect(result.data.entities.map((e) => e.name)).not.toContain("OldMigrationModel");
  });

  it("resolves package.json prisma.schema configuration", async () => {
    const result = await extractPrisma(fixture("configured-prisma"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.entities.map((e) => e.name)).toContain("ConfiguredUser");
  });

  it("resolves prisma.config.ts schema configuration", async () => {
    const result = await extractPrisma(fixture("prisma-config-project"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.entities.map((e) => e.name)).toContain("ConfigFileUser");
  });

  it("parses schemas containing block comments", async () => {
    const result = await extractPrisma(fixture("block-comments.prisma"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // 2 models + 1 enum, none lost to /** */ tokenization failures
    const names = result.data.entities.map((e) => e.name).sort();
    expect(names).toEqual(["ErrorGroupState", "Post", "User"]);

    // block-comment-like text inside a string default is untouched
    const post = result.data.entities.find((e) => e.name === "Post");
    expect(post!.properties.map((p) => p.name)).toContain("title");
  });

  it("returns file_not_found for missing file", async () => {
    const result = await extractPrisma(fixture("nonexistent.prisma"));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("file_not_found");
  });
});
