import { describe, expect, it } from "vitest";
import type { LayerState } from "@driftlens/types";
import { db004DeletedDbField } from "../rules/db004-deleted-db-field.js";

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

function makeDbState(fields: Array<{ name: string; type: string }>): LayerState {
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
          metadata: { isRelation: false, originalType: f.type },
        })),
      },
    ],
    metadata: {},
  };
}

describe("DB004 — Deleted DB field still in API spec", () => {
  it("detects API field with no matching DB field", () => {
    const api = makeApiState([
      { name: "id", type: "integer" },
      { name: "email", type: "string" },
      { name: "deletedField", type: "string" },
    ]);
    const db = makeDbState([
      { name: "id", type: "integer" },
      { name: "email", type: "string" },
    ]);

    const signals = db004DeletedDbField.detect(api, db);
    expect(signals).toHaveLength(1);
    expect(signals[0].ruleId).toBe("DB004");
    expect(signals[0].severity).toBe("critical");
    expect(signals[0].description).toContain("deletedField");
  });

  it("produces no signals when all API fields exist in DB", () => {
    const api = makeApiState([
      { name: "id", type: "integer" },
      { name: "email", type: "string" },
    ]);
    const db = makeDbState([
      { name: "id", type: "integer" },
      { name: "email", type: "string" },
      { name: "name", type: "string" },
    ]);

    const signals = db004DeletedDbField.detect(api, db);
    expect(signals).toHaveLength(0);
  });

  it("skips non-schema entities", () => {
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
    const db = makeDbState([{ name: "id", type: "integer" }]);

    const signals = db004DeletedDbField.detect(api, db);
    expect(signals).toHaveLength(0);
  });

  it("includes evidence from both layers", () => {
    const api = makeApiState([{ name: "deletedField", type: "string" }]);
    const db = makeDbState([{ name: "id", type: "integer" }]);

    const signals = db004DeletedDbField.detect(api, db);
    expect(signals).toHaveLength(1);
    expect(signals[0].evidence).toHaveLength(2);
    expect(signals[0].evidence[0].layer).toBe("api");
    expect(signals[0].evidence[1].layer).toBe("database");
  });

  it("downgrades aggregate or external API views to informational severity", () => {
    const api = makeApiState([
      { name: "id", type: "integer" },
      { name: "name", type: "string" },
      { name: "uuid", type: "string" },
      { name: "software", type: "string" },
      { name: "uptime", type: "integer" },
      { name: "publicIp", type: "string" },
    ]);
    const db = makeDbState([
      { name: "id", type: "integer" },
      { name: "name", type: "string" },
    ]);

    const signals = db004DeletedDbField.detect(api, db);
    expect(signals).toHaveLength(4);
    expect(signals.every((signal) => signal.severity === "low")).toBe(true);
    expect(signals.every((signal) => signal.changeType === "informational")).toBe(true);
    expect(signals[0].description).toContain("aggregate or external view");
  });
});
