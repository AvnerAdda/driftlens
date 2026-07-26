import { describe, expect, it } from "vitest";
import type { LayerState } from "@driftlens/types";
import { db006UnexposedRelation } from "../rules/db006-unexposed-relation.js";

function makeDbState(
  fields: Array<{
    name: string;
    type: string;
    isRelation?: boolean;
    isRelationScalar?: boolean;
    relationName?: string;
  }>,
): LayerState {
  return {
    layer: "database",
    format: "prisma",
    sourceFile: "schema.prisma",
    extractedAt: new Date().toISOString(),
    entities: [
      {
        name: "Post",
        kind: "table",
        properties: fields.map((f) => ({
          name: f.name,
          type: f.type,
          required: true,
          metadata: {
            isRelation: f.isRelation ?? false,
            isRelationScalar: f.isRelationScalar ?? false,
            ...(f.relationName ? { relationName: f.relationName } : {}),
            originalType: f.type,
          },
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
        name: "Post",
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

describe("DB006 — Relation/FK not exposed in API", () => {
  it("detects relation scalar field missing from API schema", () => {
    const db = makeDbState([
      { name: "id", type: "integer" },
      { name: "authorId", type: "integer", isRelationScalar: true, relationName: "author" },
    ]);
    const api = makeApiState([
      { name: "id", type: "integer" },
    ]);

    const signals = db006UnexposedRelation.detect(db, api);
    expect(signals).toHaveLength(1);
    expect(signals[0].ruleId).toBe("DB006");
    expect(signals[0].severity).toBe("low");
    expect(signals[0].changeType).toBe("informational");
    expect(signals[0].description).toContain("authorId");
    expect(signals[0].description).toContain("Relation scalar");
  });

  it("produces no signals when FK is exposed in API", () => {
    const db = makeDbState([
      { name: "id", type: "integer" },
      { name: "authorId", type: "integer", isRelationScalar: true, relationName: "author" },
    ]);
    const api = makeApiState([
      { name: "id", type: "integer" },
      { name: "authorId", type: "integer" },
    ]);

    const signals = db006UnexposedRelation.detect(db, api);
    expect(signals).toHaveLength(0);
  });

  it("skips virtual relation fields (isRelation=true)", () => {
    const db = makeDbState([
      { name: "id", type: "integer" },
      { name: "author", type: "User", isRelation: true },
      { name: "authorId", type: "integer", isRelationScalar: true, relationName: "author" },
    ]);
    const api = makeApiState([
      { name: "id", type: "integer" },
      // authorId missing but author (relation) should be skipped
    ]);

    const signals = db006UnexposedRelation.detect(db, api);
    expect(signals).toHaveLength(1);
    // Only authorId should be flagged, not author
    expect(signals[0].description).toContain("authorId");
  });

  it("skips plain identifier columns that are not relation-backed", () => {
    const db = makeDbState([
      { name: "id", type: "integer" },
      { name: "email", type: "string" },
      { name: "asyncJobId", type: "string" },
    ]);
    const api = makeApiState([
      { name: "id", type: "integer" },
      // email and categoryId both missing
    ]);

    const signals = db006UnexposedRelation.detect(db, api);
    expect(signals).toHaveLength(0);
  });

  it("suppresses relation scalar when the API exposes the nested relation", () => {
    const db = makeDbState([
      { name: "authorId", type: "integer", isRelationScalar: true, relationName: "author" },
    ]);
    const api = makeApiState([
      { name: "author", type: "object" },
    ]);

    const signals = db006UnexposedRelation.detect(db, api);
    expect(signals).toHaveLength(0);
  });

  it("includes suggestion about intentional omission", () => {
    const db = makeDbState([
      { name: "authorId", type: "integer", isRelationScalar: true, relationName: "author" },
    ]);
    const api = makeApiState([]);

    const signals = db006UnexposedRelation.detect(db, api);
    expect(signals).toHaveLength(1);
    expect(signals[0].suggestion).toContain("intentional");
  });
});
