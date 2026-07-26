import { describe, expect, it } from "vitest";
import type { LayerState } from "@driftlens/types";
import { db007ArrayScalarMismatch } from "../rules/db007-array-scalar-mismatch.js";

function makeDbState(fields: Array<{ name: string; type: string; isArray: boolean }>): LayerState {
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
          metadata: { isRelation: false, originalType: f.type, isArray: f.isArray },
        })),
      },
    ],
    metadata: {},
  };
}

function makeApiState(fields: Array<{ name: string; type: string; isArray: boolean }>): LayerState {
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
          metadata: { isArray: f.isArray },
        })),
      },
    ],
    metadata: {},
  };
}

function makeFrontendState(fields: Array<{ name: string; type: string; isArray: boolean }>): LayerState {
  return {
    layer: "frontend",
    format: "typescript",
    sourceFile: "types.ts",
    extractedAt: new Date().toISOString(),
    entities: [
      {
        name: "User",
        kind: "interface",
        properties: fields.map((f) => ({
          name: f.name,
          type: f.type,
          required: true,
          metadata: { isArray: f.isArray },
        })),
      },
    ],
    metadata: {},
  };
}

describe("DB007 — Array/scalar mismatch", () => {
  it("detects DB array field mapped as scalar in API", () => {
    const db = makeDbState([{ name: "tags", type: "string", isArray: true }]);
    const api = makeApiState([{ name: "tags", type: "string", isArray: false }]);

    const signals = db007ArrayScalarMismatch.detect(db, api);
    expect(signals).toHaveLength(1);
    expect(signals[0].ruleId).toBe("DB007");
    expect(signals[0].severity).toBe("high");
    expect(signals[0].description).toContain("tags");
    expect(signals[0].description).toContain("array");
  });

  it("detects DB scalar field mapped as array in API", () => {
    const db = makeDbState([{ name: "email", type: "string", isArray: false }]);
    const api = makeApiState([{ name: "email", type: "string", isArray: true }]);

    const signals = db007ArrayScalarMismatch.detect(db, api);
    expect(signals).toHaveLength(1);
    expect(signals[0].description).toContain("scalar");
  });

  it("produces no signals when array status matches", () => {
    const db = makeDbState([
      { name: "tags", type: "string", isArray: true },
      { name: "email", type: "string", isArray: false },
    ]);
    const api = makeApiState([
      { name: "tags", type: "string", isArray: true },
      { name: "email", type: "string", isArray: false },
    ]);

    const signals = db007ArrayScalarMismatch.detect(db, api);
    expect(signals).toHaveLength(0);
  });

  it("detects mismatch against frontend layer", () => {
    const db = makeDbState([{ name: "scores", type: "number", isArray: true }]);
    const frontend = makeFrontendState([{ name: "scores", type: "number", isArray: false }]);

    const signals = db007ArrayScalarMismatch.detect(db, frontend);
    expect(signals).toHaveLength(1);
    expect(signals[0].layers).toEqual(["database", "frontend"]);
  });

  it("skips relation fields", () => {
    const db: LayerState = {
      layer: "database",
      format: "prisma",
      sourceFile: "schema.prisma",
      extractedAt: new Date().toISOString(),
      entities: [
        {
          name: "User",
          kind: "table",
          properties: [
            { name: "posts", type: "Post", required: true, metadata: { isRelation: true, isArray: true, originalType: "Post" } },
          ],
        },
      ],
      metadata: {},
    };
    const api = makeApiState([{ name: "posts", type: "object", isArray: false }]);

    const signals = db007ArrayScalarMismatch.detect(db, api);
    expect(signals).toHaveLength(0);
  });

  it("skips Prisma Json fields even when API exposes an array shape", () => {
    const db = makeDbState([{ name: "questions", type: "object", isArray: false }]);
    db.entities[0].properties[0].metadata.originalType = "Json";
    const api = makeApiState([{ name: "questions", type: "object", isArray: true }]);

    const signals = db007ArrayScalarMismatch.detect(db, api);
    expect(signals).toHaveLength(0);
  });

  it("includes evidence from both layers", () => {
    const db = makeDbState([{ name: "tags", type: "string", isArray: true }]);
    const api = makeApiState([{ name: "tags", type: "string", isArray: false }]);

    const signals = db007ArrayScalarMismatch.detect(db, api);
    expect(signals[0].evidence).toHaveLength(2);
    expect(signals[0].evidence[0].layer).toBe("database");
    expect(signals[0].evidence[1].layer).toBe("api");
  });
});
