import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { extractZod } from "../extractors/zod.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
function fixture(name: string): string {
  return join(__dirname, "fixtures", name);
}

describe("zod-extractor", () => {
  it("extracts z.object() schemas from a simple blog file", async () => {
    const result = await extractZod(fixture("simple-blog-zod.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.layer).toBe("frontend");
    expect(result.data.format).toBe("zod");
    expect(result.data.entities.length).toBeGreaterThanOrEqual(2);

    const user = result.data.entities.find((e) => e.name === "User");
    expect(user).toBeDefined();
    expect(user!.kind).toBe("schema");

    const idProp = user!.properties.find((p) => p.name === "id");
    expect(idProp).toBeDefined();
    expect(idProp!.type).toBe("number");
    expect(idProp!.required).toBe(true);

    const emailProp = user!.properties.find((p) => p.name === "email");
    expect(emailProp).toBeDefined();
    expect(emailProp!.type).toBe("string");
    expect(emailProp!.required).toBe(false);
    expect(emailProp!.metadata.nullable).toBe(true);
  });

  it("detects nullable vs nullish metadata", async () => {
    const result = await extractZod(fixture("complex-zod.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const profile = result.data.entities.find((e) => e.name === "Profile");
    expect(profile).toBeDefined();

    // bio uses .nullish() — nullable AND nullish
    const bio = profile!.properties.find((p) => p.name === "bio");
    expect(bio).toBeDefined();
    expect(bio!.metadata.nullable).toBe(true);
    expect(bio!.metadata.nullish).toBe(true);

    // avatar uses .nullable() — nullable but NOT nullish
    const avatar = profile!.properties.find((p) => p.name === "avatar");
    expect(avatar).toBeDefined();
    expect(avatar!.metadata.nullable).toBe(true);
    expect(avatar!.metadata.nullish).toBe(false);
  });

  it("detects arrays", async () => {
    const result = await extractZod(fixture("simple-blog-zod.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const post = result.data.entities.find((e) => e.name === "Post");
    expect(post).toBeDefined();

    const tags = post!.properties.find((p) => p.name === "tags");
    expect(tags).toBeDefined();
    expect(tags!.metadata.isArray).toBe(true);
    expect(tags!.type).toBe("string");
  });

  it("extracts enum values from z.enum()", async () => {
    const result = await extractZod(fixture("simple-blog-zod.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const user = result.data.entities.find((e) => e.name === "User");
    expect(user).toBeDefined();

    const role = user!.properties.find((p) => p.name === "role");
    expect(role).toBeDefined();
    expect(role!.type).toBe("enum");
    expect(role!.metadata.enumValues).toEqual(["ADMIN", "USER"]);
  });

  it("extracts standalone z.enum() as enum entities", async () => {
    const result = await extractZod(fixture("complex-zod.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const statusEnum = result.data.entities.find((e) => e.name === "Status" && e.kind === "enum");
    expect(statusEnum).toBeDefined();
    expect(statusEnum!.properties.map((p) => p.name)).toEqual(["ACTIVE", "INACTIVE", "SUSPENDED"]);
  });

  it("returns empty entities for a file with no Zod schemas", async () => {
    const result = await extractZod(fixture("empty-zod.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.entities).toHaveLength(0);
  });

  it("ignores non-Zod exports", async () => {
    const result = await extractZod(fixture("complex-zod.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // Should NOT have entities for SOME_CONSTANT or helperFn
    const names = result.data.entities.map((e) => e.name);
    expect(names).not.toContain("SOME_CONSTANT");
    expect(names).not.toContain("helperFn");
  });

  it("returns error for non-existent file", async () => {
    const result = await extractZod("/nonexistent/path/schema.ts");
    expect(result.ok).toBe(false);
    if (result.ok) return;

    expect(result.error.code).toBe("file_not_found");
  });

  it("extracts z.record() as object type", async () => {
    const result = await extractZod(fixture("complex-zod.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const profile = result.data.entities.find((e) => e.name === "Profile");
    expect(profile).toBeDefined();

    const metadata = profile!.properties.find((p) => p.name === "metadata");
    expect(metadata).toBeDefined();
    expect(metadata!.type).toBe("object");
  });

  it("handles nullable arrays", async () => {
    const result = await extractZod(fixture("complex-zod.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const profile = result.data.entities.find((e) => e.name === "Profile");
    expect(profile).toBeDefined();

    const tags = profile!.properties.find((p) => p.name === "tags");
    expect(tags).toBeDefined();
    expect(tags!.metadata.isArray).toBe(true);
    expect(tags!.metadata.nullable).toBe(true);
  });

  it("extracts v4-style Zod schemas via _zod.def", async () => {
    const result = await extractZod(fixture("fake-zod4.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const user = result.data.entities.find((e) => e.name === "UserV4");
    expect(user).toBeDefined();
    expect(user!.properties.find((p) => p.name === "id")?.type).toBe("number");
    expect(user!.properties.find((p) => p.name === "email")?.metadata.nullable).toBe(true);
    expect(user!.properties.find((p) => p.name === "tags")?.metadata.isArray).toBe(true);

    const status = result.data.entities.find((e) => e.name === "StatusV4" && e.kind === "enum");
    expect(status?.properties.map((p) => p.name)).toEqual(["ACTIVE", "INACTIVE"]);
  });

  it("resolves tsconfig path aliases when importing schema files", async () => {
    const result = await extractZod(fixture("alias-zod/schema.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const user = result.data.entities.find((e) => e.name === "User");
    expect(user).toBeDefined();
    const names = user!.properties.map((p) => p.name).sort();
    expect(names).toEqual(["email", "id", "nickname"]);
  });

  it("classifies missing third-party dependencies as an install problem", async () => {
    const result = await extractZod(fixture("missing-dep-zod.ts"));
    expect(result.ok).toBe(false);
    if (result.ok) return;

    expect(result.error.message).toContain("project dependencies not installed");
    expect(result.error.retryable).toBe(true);
  });

  it("times out runtime imports that hang", async () => {
    const result = await extractZod(fixture("slow-zod.ts"), { timeoutMs: 50 });
    expect(result.ok).toBe(false);
    if (result.ok) return;

    expect(result.error.code).toBe("parse_error");
    expect(result.error.message).toContain("timed out");
    expect(result.error.retryable).toBe(true);
  });
});
