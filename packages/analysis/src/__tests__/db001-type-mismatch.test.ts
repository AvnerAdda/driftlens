import { describe, expect, it } from "vitest";
import type { LayerState } from "@driftlens/types";
import { db001TypeMismatch } from "../rules/db001-type-mismatch.js";

function makeDbState(fields: Array<{ name: string; type: string; originalType: string }>): LayerState {
  return {
    layer: "database",
    format: "prisma",
    sourceFile: "schema.prisma",
    extractedAt: new Date().toISOString(),
    entities: [
      {
        name: "User",
        kind: "table",
        properties: fields.map((f) => ({
          name: f.name,
          type: f.type,
          required: true,
          metadata: { isRelation: false, originalType: f.originalType },
        })),
      },
    ],
    metadata: {},
  };
}

function makeApiState(fields: Array<{ name: string; type: string }>): LayerState {
  return {
    layer: "api",
    format: "openapi",
    sourceFile: "openapi.yaml",
    extractedAt: new Date().toISOString(),
    entities: [
      {
        name: "User",
        kind: "schema",
        properties: fields.map((f) => ({
          name: f.name,
          type: f.type,
          required: true,
          metadata: {},
        })),
      },
    ],
    metadata: {},
  };
}

describe("DB001 — Type mismatch", () => {
  it("detects Int vs string mismatch", () => {
    const db = makeDbState([{ name: "id", type: "integer", originalType: "Int" }]);
    const api = makeApiState([{ name: "id", type: "string" }]);

    const signals = db001TypeMismatch.detect(db, api);
    expect(signals).toHaveLength(1);
    expect(signals[0].ruleId).toBe("DB001");
    expect(signals[0].changeType).toBe("breaking");
    expect(signals[0].confidence).toBe(1.0);
  });

  it("does not flag Int vs integer (compatible)", () => {
    const db = makeDbState([{ name: "id", type: "integer", originalType: "Int" }]);
    const api = makeApiState([{ name: "id", type: "integer" }]);

    const signals = db001TypeMismatch.detect(db, api);
    expect(signals).toHaveLength(0);
  });

  it("does not flag String vs string (compatible)", () => {
    const db = makeDbState([{ name: "email", type: "string", originalType: "String" }]);
    const api = makeApiState([{ name: "email", type: "string" }]);

    const signals = db001TypeMismatch.detect(db, api);
    expect(signals).toHaveLength(0);
  });

  it("detects DB to frontend type mismatch when no API layer is present", () => {
    const db = makeDbState([{ name: "id", type: "integer", originalType: "Int" }]);
    const frontend: LayerState = {
      layer: "frontend",
      format: "typescript",
      sourceFile: "types.ts",
      extractedAt: new Date().toISOString(),
      entities: [
        {
          name: "User",
          kind: "interface",
          properties: [
            { name: "id", type: "string", required: true, metadata: {} },
          ],
        },
      ],
      metadata: {},
    };

    const signals = db001TypeMismatch.detect(db, frontend);
    expect(signals).toHaveLength(1);
    expect(signals[0].layers).toEqual(["database", "frontend"]);
    expect(signals[0].description).toContain("frontend");
  });
});
