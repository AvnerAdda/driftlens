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

  it("falls back to static extraction when third-party dependencies block runtime import", async () => {
    const result = await extractZod(fixture("missing-dep-zod.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.metadata.extractionMode).toBe("static-fallback");

    const orphan = result.data.entities.find((e) => e.name === "Orphan");
    expect(orphan).toBeDefined();
    expect(orphan!.properties.find((p) => p.name === "id")?.type).toBe("string");

    const email = orphan!.properties.find((p) => p.name === "email");
    expect(email?.required).toBe(false);
    expect(email?.metadata.nullable).toBe(true);

    const nickname = orphan!.properties.find((p) => p.name === "nickname");
    expect(nickname?.required).toBe(false);
    expect(nickname?.metadata.nullable).toBe(false);

    const bio = orphan!.properties.find((p) => p.name === "bio");
    expect(bio?.required).toBe(false);
    expect(bio?.metadata.nullable).toBe(true);
    expect(bio?.metadata.nullish).toBe(true);

    const roles = orphan!.properties.find((p) => p.name === "roles");
    expect(roles?.type).toBe("enum");
    expect(roles?.metadata.isArray).toBe(true);
    expect(roles?.metadata.enumValues).toEqual(["ADMIN", "USER"]);

    const role = result.data.entities.find((e) => e.name === "Role" && e.kind === "enum");
    expect(role?.properties.map((p) => p.name)).toEqual(["ADMIN", "USER"]);
  });

  it("classifies Zod schema usage from file path and export name", async () => {
    const actionResult = await extractZod(fixture("actions/schema.ts"));
    expect(actionResult.ok).toBe(true);
    if (!actionResult.ok) return;

    const apiKey = actionResult.data.entities.find((e) => e.name === "apiKey");
    expect(apiKey?.metadata?.zodSchemaUsage).toBe("write");
    expect(apiKey?.metadata?.zodSchemaUsageReason).toBe("path segment 'actions'");

    const responseResult = await extractZod(fixture("response-zod.ts"));
    expect(responseResult.ok).toBe(true);
    if (!responseResult.ok) return;

    const customer = responseResult.data.entities.find((e) => e.name === "CustomerResponse");
    expect(customer?.metadata?.zodSchemaUsage).toBe("read");
    expect(customer?.metadata?.zodSchemaUsageReason).toBe("export suffix 'Response'");
  });

  it("classifies missing third-party dependencies as an install problem when static extraction cannot recover", async () => {
    const result = await extractZod(fixture("missing-dep-no-schema-zod.ts"));
    expect(result.ok).toBe(false);
    if (result.ok) return;

    expect(result.error.message).toContain("project dependencies not installed");
    expect(result.error.retryable).toBe(true);
  });

  it("extracts tRPC procedure inputs and outputs as read/write-classified entities", async () => {
    const result = await extractZod(fixture("trpc-router-zod.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const names = result.data.entities.map((e) => e.name).sort();
    expect(names).toEqual([
      "note.create.input",
      "note.list.input",
      "note.list.output",
      "note.settings.update.input",
    ]);

    // Mutation input: write-classified regardless of naming, with the merged shape
    const createInput = result.data.entities.find((e) => e.name === "note.create.input");
    expect(createInput?.metadata.zodSchemaUsage).toBe("write");
    expect(createInput?.metadata.zodSchemaUsageReason).toBe("trpc procedure input");
    expect(createInput?.metadata.trpcProcedureType).toBe("mutation");
    const title = createInput?.properties.find((p) => p.name === "title");
    expect(title?.type).toBe("string");
    expect(title?.required).toBe(true);
    const body = createInput?.properties.find((p) => p.name === "body");
    expect(body?.required).toBe(false);

    // Query output: read-classified even though the procedure is a query, not a mutation
    const listOutput = result.data.entities.find((e) => e.name === "note.list.output");
    expect(listOutput?.metadata.zodSchemaUsage).toBe("read");
    expect(listOutput?.metadata.zodSchemaUsageReason).toBe("trpc procedure output");
    expect(listOutput?.metadata.trpcProcedureType).toBe("query");
    const status = listOutput?.properties.find((p) => p.name === "status");
    expect(status?.type).toBe("enum");
    expect(status?.metadata.enumValues).toEqual(["DRAFT", "PUBLISHED"]);

    // Query input: still write-classified — input shape, not the entity's read contract
    const listInput = result.data.entities.find((e) => e.name === "note.list.input");
    expect(listInput?.metadata.zodSchemaUsage).toBe("write");

    // Nested router: dot-separated procedure name flattened under the base router name
    const nestedInput = result.data.entities.find((e) => e.name === "note.settings.update.input");
    expect(nestedInput).toBeDefined();
    expect(nestedInput?.properties.find((p) => p.name === "theme")?.metadata.enumValues).toEqual(["LIGHT", "DARK"]);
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
