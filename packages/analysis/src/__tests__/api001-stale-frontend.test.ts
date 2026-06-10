import { describe, expect, it } from "vitest";
import type { LayerState } from "@driftlens/types";
import { api001StaleFrontend } from "../rules/api001-stale-frontend.js";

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

describe("API001 — Stale frontend interface", () => {
  it("detects API field missing from frontend", () => {
    const api = makeApiState([
      { name: "id", type: "integer" },
      { name: "email", type: "string" },
      { name: "avatar", type: "string" },
    ]);
    const frontend = makeFrontendState([
      { name: "id", type: "number" },
      { name: "email", type: "string" },
    ]);

    const signals = api001StaleFrontend.detect(api, frontend);
    expect(signals).toHaveLength(1);
    expect(signals[0].ruleId).toBe("API001");
    expect(signals[0].severity).toBe("medium");
    expect(signals[0].description).toContain("avatar");
  });

  it("produces no signals when frontend includes all API fields", () => {
    const api = makeApiState([
      { name: "id", type: "integer" },
      { name: "email", type: "string" },
    ]);
    const frontend = makeFrontendState([
      { name: "id", type: "number" },
      { name: "email", type: "string" },
      { name: "extra", type: "string" },
    ]);

    const signals = api001StaleFrontend.detect(api, frontend);
    expect(signals).toHaveLength(0);
  });

  it("skips endpoint entities", () => {
    const api: LayerState = {
      layer: "api",
      format: "openapi",
      sourceFile: "openapi.yaml",
      extractedAt: new Date().toISOString(),
      entities: [
        {
          name: "GET /users",
          kind: "endpoint",
          properties: [{ name: "operationId", type: "string", required: false, metadata: {} }],
        },
      ],
      metadata: {},
    };
    const frontend = makeFrontendState([{ name: "id", type: "number" }]);

    const signals = api001StaleFrontend.detect(api, frontend);
    expect(signals).toHaveLength(0);
  });

  it("includes evidence from both layers", () => {
    const api = makeApiState([{ name: "newField", type: "string" }]);
    const frontend = makeFrontendState([{ name: "id", type: "number" }]);

    const signals = api001StaleFrontend.detect(api, frontend);
    expect(signals).toHaveLength(1);
    expect(signals[0].evidence).toHaveLength(2);
    expect(signals[0].evidence[0].layer).toBe("api");
    expect(signals[0].evidence[1].layer).toBe("frontend");
  });
});
