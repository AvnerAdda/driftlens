import { describe, expect, it } from "vitest";
import {
  LayerStateSchema,
  DriftSignalSchema,
  ConfigSchema,
  ok,
  err,
} from "../index.js";

describe("LayerStateSchema", () => {
  it("accepts a valid LayerState", () => {
    const valid = {
      layer: "database",
      format: "prisma",
      sourceFile: "schema.prisma",
      extractedAt: "2024-01-01T00:00:00Z",
      entities: [
        {
          name: "User",
          kind: "table",
          properties: [
            { name: "id", type: "integer", required: true, metadata: {} },
            { name: "email", type: "string", required: true, metadata: {} },
          ],
        },
      ],
      metadata: {},
    };
    const result = LayerStateSchema.safeParse(valid);
    expect(result.success).toBe(true);
  });

  it("rejects missing layer field", () => {
    const result = LayerStateSchema.safeParse({
      format: "prisma",
      sourceFile: "schema.prisma",
      extractedAt: "2024-01-01T00:00:00Z",
      entities: [],
      metadata: {},
    });
    expect(result.success).toBe(false);
  });

  it("rejects invalid layer enum value", () => {
    const result = LayerStateSchema.safeParse({
      layer: "unknown",
      format: "prisma",
      sourceFile: "schema.prisma",
      extractedAt: "2024-01-01T00:00:00Z",
      entities: [],
      metadata: {},
    });
    expect(result.success).toBe(false);
  });

  it("rejects entity with missing properties array", () => {
    const result = LayerStateSchema.safeParse({
      layer: "database",
      format: "prisma",
      sourceFile: "schema.prisma",
      extractedAt: "2024-01-01T00:00:00Z",
      entities: [{ name: "User", kind: "table" }],
      metadata: {},
    });
    expect(result.success).toBe(false);
  });
});

describe("DriftSignalSchema", () => {
  it("accepts a valid DriftSignal", () => {
    const valid = {
      id: "signal-1",
      ruleId: "DB003",
      layers: ["database", "api"],
      severity: "medium",
      changeType: "potentially_breaking",
      confidence: 1.0,
      description: "Field 'email' missing from API",
      evidence: [
        {
          layer: "database",
          sourceFile: "schema.prisma",
          entityName: "User",
          detail: "Field 'email' exists in Prisma model",
        },
      ],
      suggestion: "Add 'email' property to the OpenAPI User schema",
    };
    const result = DriftSignalSchema.safeParse(valid);
    expect(result.success).toBe(true);
  });

  it("rejects confidence out of range", () => {
    const result = DriftSignalSchema.safeParse({
      id: "signal-1",
      ruleId: "DB001",
      layers: ["database", "api"],
      severity: "high",
      changeType: "breaking",
      confidence: 1.5,
      description: "Type mismatch",
      evidence: [],
      suggestion: "Fix types",
    });
    expect(result.success).toBe(false);
  });
});

describe("ConfigSchema", () => {
  it("accepts minimal config", () => {
    const result = ConfigSchema.safeParse({});
    expect(result.success).toBe(true);
  });

  it("accepts full config", () => {
    const result = ConfigSchema.safeParse({
      $schema: "https://driftlens.dev/schema.json",
      extends: ["config:recommended"],
      rules: { "DB001": "error", "DB003": "warn" },
      files: { include: ["src/**"], ignore: ["**/generated/**"] },
      overrides: [{ files: ["tests/**"], rules: { "DB001": "off" } }],
    });
    expect(result.success).toBe(true);
  });
});

describe("Result helpers", () => {
  it("ok() produces success result", () => {
    const result = ok(42);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toBe(42);
    }
  });

  it("err() produces failure result", () => {
    const result = err("something went wrong");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe("something went wrong");
    }
  });

  it("Result discriminated union narrows correctly", () => {
    const result = ok("hello") as ReturnType<typeof ok<string>> | ReturnType<typeof err<Error>>;
    if (result.ok) {
      expect(result.data).toBe("hello");
    } else {
      expect.unreachable("Should not reach error branch");
    }
  });
});
