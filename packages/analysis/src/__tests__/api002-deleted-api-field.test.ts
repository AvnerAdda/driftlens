import { describe, expect, it } from "vitest";
import type { LayerState } from "@driftlens/types";
import { api002DeletedApiField } from "../rules/api002-deleted-api-field.js";

function makeFrontendState(fields: Array<{ name: string; type: string }>): LayerState {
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
          metadata: {},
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

describe("API002 — Deleted API field still in frontend", () => {
  it("detects frontend field with no matching API field", () => {
    const frontend = makeFrontendState([
      { name: "id", type: "number" },
      { name: "email", type: "string" },
      { name: "deletedField", type: "string" },
    ]);
    const api = makeApiState([
      { name: "id", type: "integer" },
      { name: "email", type: "string" },
    ]);

    const signals = api002DeletedApiField.detect(frontend, api);
    expect(signals).toHaveLength(1);
    expect(signals[0].ruleId).toBe("API002");
    expect(signals[0].severity).toBe("high");
    expect(signals[0].description).toContain("deletedField");
  });

  it("produces no signals when all frontend fields exist in API", () => {
    const frontend = makeFrontendState([
      { name: "id", type: "number" },
      { name: "email", type: "string" },
    ]);
    const api = makeApiState([
      { name: "id", type: "integer" },
      { name: "email", type: "string" },
      { name: "name", type: "string" },
    ]);

    const signals = api002DeletedApiField.detect(frontend, api);
    expect(signals).toHaveLength(0);
  });

  it("skips enum entities in frontend", () => {
    const frontend: LayerState = {
      layer: "frontend",
      format: "typescript",
      sourceFile: "types.ts",
      extractedAt: new Date().toISOString(),
      entities: [
        {
          name: "Role",
          kind: "enum",
          properties: [{ name: "USER", type: "enum_value", required: true, metadata: {} }],
        },
      ],
      metadata: {},
    };
    const api = makeApiState([{ name: "id", type: "integer" }]);

    const signals = api002DeletedApiField.detect(frontend, api);
    expect(signals).toHaveLength(0);
  });

  it("includes evidence from both layers", () => {
    const frontend = makeFrontendState([{ name: "ghost", type: "string" }]);
    const api = makeApiState([{ name: "id", type: "integer" }]);

    const signals = api002DeletedApiField.detect(frontend, api);
    expect(signals).toHaveLength(1);
    expect(signals[0].evidence).toHaveLength(2);
    expect(signals[0].evidence[0].layer).toBe("frontend");
    expect(signals[0].evidence[1].layer).toBe("api");
  });
});
