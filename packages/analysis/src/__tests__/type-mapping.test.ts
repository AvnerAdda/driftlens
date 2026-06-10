import { describe, expect, it } from "vitest";
import { areTypesCompatible } from "../type-mapping.js";

describe("areTypesCompatible", () => {
  describe("Prisma to OpenAPI (default)", () => {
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

  describe("OpenAPI to TypeScript", () => {
    it("maps integer to number", () => {
      expect(areTypesCompatible("integer", "number", "api", "frontend")).toBe(true);
    });

    it("rejects integer to string", () => {
      expect(areTypesCompatible("integer", "string", "api", "frontend")).toBe(false);
    });

    it("maps string to string", () => {
      expect(areTypesCompatible("string", "string", "api", "frontend")).toBe(true);
    });

    it("maps boolean to boolean", () => {
      expect(areTypesCompatible("boolean", "boolean", "api", "frontend")).toBe(true);
    });
  });

  describe("Prisma to TypeScript", () => {
    it("maps integer to number", () => {
      expect(areTypesCompatible("integer", "number", "database", "frontend")).toBe(true);
    });

    it("maps bigint to number", () => {
      expect(areTypesCompatible("bigint", "number", "database", "frontend")).toBe(true);
    });

    it("maps bigint to bigint", () => {
      expect(areTypesCompatible("bigint", "bigint", "database", "frontend")).toBe(true);
    });

    it("rejects integer to string", () => {
      expect(areTypesCompatible("integer", "string", "database", "frontend")).toBe(false);
    });
  });

  describe("explicit layer pairs", () => {
    it("database->api uses Prisma-to-OpenAPI map", () => {
      expect(areTypesCompatible("integer", "integer", "database", "api")).toBe(true);
      expect(areTypesCompatible("integer", "number", "database", "api")).toBe(true);
    });

    it("falls back to case-insensitive match for unknown enum types", () => {
      expect(areTypesCompatible("Role", "role", "database", "frontend")).toBe(true);
    });
  });
});
