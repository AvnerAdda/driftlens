import { describe, expect, it } from "vitest";
import { areTypesCompatible } from "../type-mapping.js";

describe("areTypesCompatible", () => {
  it("maps string to string", () => {
    expect(areTypesCompatible("string", "string")).toBe(true);
  });

  it("maps integer to integer", () => {
    expect(areTypesCompatible("integer", "integer")).toBe(true);
  });

  it("maps integer to number (compatible)", () => {
    expect(areTypesCompatible("integer", "number")).toBe(true);
  });

  it("rejects string vs integer", () => {
    expect(areTypesCompatible("string", "integer")).toBe(false);
  });

  it("rejects integer vs string", () => {
    expect(areTypesCompatible("integer", "string")).toBe(false);
  });

  it("maps boolean to boolean", () => {
    expect(areTypesCompatible("boolean", "boolean")).toBe(true);
  });

  it("maps bigint to integer (compatible)", () => {
    expect(areTypesCompatible("bigint", "integer")).toBe(true);
  });

  it("maps bigint to string (compatible)", () => {
    expect(areTypesCompatible("bigint", "string")).toBe(true);
  });

  it("maps object to object", () => {
    expect(areTypesCompatible("object", "object")).toBe(true);
  });

  it("falls back to case-insensitive exact match for unknown types", () => {
    expect(areTypesCompatible("Role", "role")).toBe(true);
    expect(areTypesCompatible("Role", "Status")).toBe(false);
  });
});
