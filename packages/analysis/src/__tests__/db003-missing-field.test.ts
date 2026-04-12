import { describe, expect, it } from "vitest";
import type { LayerState } from "@driftlens/types";
import { db003MissingField } from "../rules/db003-missing-field.js";

function makeDbState(
  fields: Array<{ name: string; isRelation?: boolean }>,
): LayerState {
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
          required: true,
          metadata: {
            isRelation: f.isRelation ?? false,
            originalType: "String",
          },
        })),
      },
    ],
    metadata: {},
  };
}

function makeApiState(fields: string[]): LayerState {
  return {
    layer: "api",
    format: "openapi",
    sourceFile: "openapi.yaml",
    extractedAt: new Date().toISOString(),
    entities: [
      {
        name: "User",
        kind: "schema",
        properties: fields.map((name) => ({
          name,
          type: "string",
          required: true,
          metadata: {},
        })),
      },
    ],
    metadata: {},
  };
}

describe("DB003 — Missing field from DB to API", () => {
  it("detects field present in DB but missing from API", () => {
    const db = makeDbState([{ name: "id" }, { name: "email" }, { name: "name" }]);
    const api = makeApiState(["id", "name"]);

    const signals = db003MissingField.detect(db, api);
    expect(signals).toHaveLength(1);
    expect(signals[0].ruleId).toBe("DB003");
    expect(signals[0].changeType).toBe("potentially_breaking");
    expect(signals[0].description).toContain("email");
  });

  it("does not flag when all fields match", () => {
    const db = makeDbState([{ name: "id" }, { name: "email" }]);
    const api = makeApiState(["id", "email"]);

    const signals = db003MissingField.detect(db, api);
    expect(signals).toHaveLength(0);
  });

  it("skips relation fields", () => {
    const db = makeDbState([
      { name: "id" },
      { name: "posts", isRelation: true },
    ]);
    const api = makeApiState(["id"]);

    const signals = db003MissingField.detect(db, api);
    expect(signals).toHaveLength(0);
  });
});
