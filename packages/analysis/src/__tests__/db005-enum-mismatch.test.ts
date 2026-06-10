import { describe, expect, it } from "vitest";
import type { LayerState } from "@driftlens/types";
import { db005EnumMismatch } from "../rules/db005-enum-mismatch.js";

function makeDbEnumState(values: string[]): LayerState {
  return {
    layer: "database",
    format: "prisma",
    sourceFile: "schema.prisma",
    extractedAt: new Date().toISOString(),
    entities: [
      {
        name: "Role",
        kind: "enum",
        properties: values.map((v) => ({
          name: v,
          type: "enum_value",
          required: true,
          metadata: {},
        })),
      },
    ],
    metadata: {},
  };
}

function makeFrontendEnumState(values: string[]): LayerState {
  return {
    layer: "frontend",
    format: "typescript",
    sourceFile: "types.ts",
    extractedAt: new Date().toISOString(),
    entities: [
      {
        name: "Role",
        kind: "enum",
        properties: values.map((v) => ({
          name: v,
          type: "enum_value",
          required: true,
          metadata: {},
        })),
      },
    ],
    metadata: {},
  };
}

describe("DB005 — Enum value mismatch", () => {
  it("detects value in DB not in frontend", () => {
    const db = makeDbEnumState(["USER", "ADMIN", "MODERATOR"]);
    const frontend = makeFrontendEnumState(["USER", "ADMIN"]);

    const signals = db005EnumMismatch.detect(db, frontend);
    expect(signals).toHaveLength(1);
    expect(signals[0].ruleId).toBe("DB005");
    expect(signals[0].description).toContain("MODERATOR");
    expect(signals[0].description).toContain("missing from frontend");
  });

  it("detects value in frontend not in DB", () => {
    const db = makeDbEnumState(["USER", "ADMIN"]);
    const frontend = makeFrontendEnumState(["USER", "ADMIN", "GUEST"]);

    const signals = db005EnumMismatch.detect(db, frontend);
    expect(signals).toHaveLength(1);
    expect(signals[0].description).toContain("GUEST");
    expect(signals[0].description).toContain("missing from database");
  });

  it("detects mismatches in both directions", () => {
    const db = makeDbEnumState(["USER", "ADMIN", "MODERATOR"]);
    const frontend = makeFrontendEnumState(["USER", "ADMIN", "GUEST"]);

    const signals = db005EnumMismatch.detect(db, frontend);
    expect(signals).toHaveLength(2);

    const descriptions = signals.map((s) => s.description);
    expect(descriptions.some((d) => d.includes("MODERATOR"))).toBe(true);
    expect(descriptions.some((d) => d.includes("GUEST"))).toBe(true);
  });

  it("produces no signals for matching enums", () => {
    const db = makeDbEnumState(["USER", "ADMIN", "MODERATOR"]);
    const frontend = makeFrontendEnumState(["USER", "ADMIN", "MODERATOR"]);

    const signals = db005EnumMismatch.detect(db, frontend);
    expect(signals).toHaveLength(0);
  });

  it("skips non-enum entities", () => {
    const db: LayerState = {
      layer: "database",
      format: "prisma",
      sourceFile: "schema.prisma",
      extractedAt: new Date().toISOString(),
      entities: [
        {
          name: "User",
          kind: "table",
          properties: [{ name: "id", type: "integer", required: true, metadata: { isRelation: false } }],
        },
      ],
      metadata: {},
    };
    const frontend = makeFrontendEnumState(["USER"]);

    const signals = db005EnumMismatch.detect(db, frontend);
    expect(signals).toHaveLength(0);
  });
});
