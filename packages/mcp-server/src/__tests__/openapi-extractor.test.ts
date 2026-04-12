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
