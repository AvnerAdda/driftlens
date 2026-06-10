import { describe, expect, it } from "vitest";
import { extractOpenApi } from "../extractors/openapi.js";
import { fixture } from "./test-utils.js";

describe("extractOpenApi", () => {
  it("extracts schemas and endpoints from a valid spec", async () => {
    const result = await extractOpenApi(fixture("simple-blog-openapi.yaml"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.layer).toBe("api");
    expect(result.data.format).toBe("openapi");

    // 2 schemas (User, Post) + 2 endpoints (GET /users, GET /posts)
    const schemas = result.data.entities.filter((e) => e.kind === "schema");
    expect(schemas).toHaveLength(2);

    const endpoints = result.data.entities.filter((e) => e.kind === "endpoint");
    expect(endpoints).toHaveLength(2);
  });

  it("populates sourceFile, extractedAt, and metadata", async () => {
    const result = await extractOpenApi(fixture("simple-blog-openapi.yaml"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.sourceFile).toContain("simple-blog-openapi.yaml");
    expect(result.data.extractedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(result.data.metadata).toBeDefined();
    expect(result.data.metadata.version).toBeDefined();
  });

  it("extracts schema properties with correct types and required flags", async () => {
    const result = await extractOpenApi(fixture("simple-blog-openapi.yaml"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const user = result.data.entities.find(
      (e) => e.kind === "schema" && e.name === "User",
    );
    expect(user).toBeDefined();

    const idProp = user!.properties.find((p) => p.name === "id");
    expect(idProp!.type).toBe("integer");
    expect(idProp!.required).toBe(true);

    const nameProp = user!.properties.find((p) => p.name === "name");
    expect(nameProp!.type).toBe("string");
    expect(nameProp!.required).toBe(true);

    // Note: email is intentionally missing from this fixture for DB003 testing
    expect(user!.properties.find((p) => p.name === "email")).toBeUndefined();
  });

  it("extracts nullable metadata across 3.0 and 3.1 dialects", async () => {
    const result = await extractOpenApi(fixture("nullable-openapi.yaml"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const contact = result.data.entities.find(
      (e) => e.kind === "schema" && e.name === "Contact",
    );
    expect(contact).toBeDefined();
    const prop = (name: string) => contact!.properties.find((p) => p.name === name)!;

    // 3.0 keyword: nullable: true
    expect(prop("legacyNote").metadata.nullable).toBe(true);
    expect(prop("legacyNote").type).toBe("string");

    // 3.1 type union: ["string", "null"]
    expect(prop("unionNote").metadata.nullable).toBe(true);
    expect(prop("unionNote").type).toBe("string");

    // 3.1 anyOf with { type: "null" } member
    expect(prop("composedNote").metadata.nullable).toBe(true);
    expect(prop("composedNote").type).toBe("string");

    // 3.1 oneOf with { type: "null" } member — resolves inner type and format
    expect(prop("choiceNote").metadata.nullable).toBe(true);
    expect(prop("choiceNote").type).toBe("integer");
    expect(prop("choiceNote").metadata.format).toBe("int64");

    // plain property stays non-nullable
    expect(prop("plainNote").metadata.nullable).toBe(false);

    // nullable array union keeps isArray and item type
    expect(prop("tags").metadata.nullable).toBe(true);
    expect(prop("tags").metadata.isArray).toBe(true);
    expect(prop("tags").type).toBe("string");
  });

  it("extracts isArray metadata for array properties", async () => {
    const result = await extractOpenApi(fixture("simple-blog-openapi.yaml"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const post = result.data.entities.find(
      (e) => e.kind === "schema" && e.name === "Post",
    );
    expect(post).toBeDefined();

    // Non-array property should have isArray: false
    const titleProp = post!.properties.find((p) => p.name === "title");
    expect(titleProp!.metadata.isArray).toBe(false);

    // Also verify on User schema
    const user = result.data.entities.find(
      (e) => e.kind === "schema" && e.name === "User",
    );
    const idProp = user!.properties.find((p) => p.name === "id");
    expect(idProp!.metadata.isArray).toBe(false);
  });

  it("extracts enum component schemas as enum entities", async () => {
    const result = await extractOpenApi(fixture("enum-openapi.yaml"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const actionType = result.data.entities.find((e) => e.name === "ActionType");
    expect(actionType).toBeDefined();
    expect(actionType!.kind).toBe("enum");
    expect(actionType!.properties.map((prop) => prop.name)).toEqual([
      "LABEL",
      "ARCHIVE",
      "MARK_READ",
    ]);
    expect(actionType!.properties.every((prop) => prop.type === "enum_value")).toBe(true);
  });

  it("marks component schemas by request/response usage", async () => {
    const result = await extractOpenApi(fixture("request-response-openapi.yaml"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const user = result.data.entities.find((e) => e.name === "User");
    const createUserInput = result.data.entities.find((e) => e.name === "CreateUserInput");

    expect(user?.metadata?.openapiUsage).toEqual(["response"]);
    expect(user?.metadata?.responseSchema).toBe(true);
    expect(user?.metadata?.requestSchema).toBe(false);
    expect(createUserInput?.metadata?.openapiUsage).toEqual(["request"]);
    expect(createUserInput?.metadata?.requestSchema).toBe(true);
    expect(createUserInput?.metadata?.responseSchema).toBe(false);
  });

  it("returns parse_error for malformed OpenAPI", async () => {
    const result = await extractOpenApi(fixture("malformed-openapi.yaml"));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("parse_error");
  });

  it("returns file_not_found for missing file", async () => {
    const result = await extractOpenApi(fixture("nonexistent.yaml"));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("file_not_found");
  });
});
