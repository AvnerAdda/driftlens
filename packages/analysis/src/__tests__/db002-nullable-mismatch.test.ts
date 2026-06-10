import { describe, expect, it } from "vitest";
import type { LayerState } from "@driftlens/types";
import { db002NullableMismatch } from "../rules/db002-nullable-mismatch.js";

function makeDbState(fields: Array<{ name: string; required: boolean }>): LayerState {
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
          type: "string",
          required: f.required,
          metadata: { isRelation: false },
        })),
      },
    ],
    metadata: {},
  };
}

function makeApiState(
  fields: Array<{ name: string; required: boolean; nullable?: boolean }>,
): LayerState {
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
          type: "string",
          required: f.required,
          metadata: f.nullable === undefined ? {} : { nullable: f.nullable },
        })),
      },
    ],
    metadata: {},
  };
}

describe("DB002 — Nullable mismatch", () => {
  it("detects optional in DB but required in API", () => {
    const db = makeDbState([{ name: "name", required: false }]);
    const api = makeApiState([{ name: "name", required: true }]);

    const signals = db002NullableMismatch.detect(db, api);
    expect(signals).toHaveLength(1);
    expect(signals[0].ruleId).toBe("DB002");
    expect(signals[0].changeType).toBe("breaking");
  });

  it("detects required in DB but optional in API", () => {
    const db = makeDbState([{ name: "email", required: true }]);
    const api = makeApiState([{ name: "email", required: false }]);

    const signals = db002NullableMismatch.detect(db, api);
    expect(signals).toHaveLength(1);
  });

  it("detects requiredness drift directly against frontend types", () => {
    const db = makeDbState([{ name: "email", required: true }]);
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
            { name: "email", type: "string", required: false, metadata: {} },
          ],
        },
      ],
      metadata: {},
    };

    const signals = db002NullableMismatch.detect(db, frontend);
    expect(signals).toHaveLength(1);
    expect(signals[0].layers).toEqual(["database", "frontend"]);
  });

  it("does not flag when both are optional", () => {
    const db = makeDbState([{ name: "name", required: false }]);
    const api = makeApiState([{ name: "name", required: false }]);

    const signals = db002NullableMismatch.detect(db, api);
    expect(signals).toHaveLength(0);
  });

  it("does not flag when both are required", () => {
    const db = makeDbState([{ name: "email", required: true }]);
    const api = makeApiState([{ name: "email", required: true }]);

    const signals = db002NullableMismatch.detect(db, api);
    expect(signals).toHaveLength(0);
  });

  it("does not flag optional DB field when API property is required but nullable", () => {
    // OpenAPI `required` + `nullable: true` allows null — same contract as Prisma `String?`
    const db = makeDbState([{ name: "name", required: false }]);
    const api = makeApiState([{ name: "name", required: true, nullable: true }]);

    const signals = db002NullableMismatch.detect(db, api);
    expect(signals).toHaveLength(0);
  });

  it("flags required DB field when API property is required but nullable", () => {
    const db = makeDbState([{ name: "email", required: true }]);
    const api = makeApiState([{ name: "email", required: true, nullable: true }]);

    const signals = db002NullableMismatch.detect(db, api);
    expect(signals).toHaveLength(1);
    expect(signals[0].description).toContain("nullable in api");
  });
});
