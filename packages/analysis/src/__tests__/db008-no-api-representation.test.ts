import { describe, expect, it } from "vitest";
import type { LayerState } from "@driftlens/types";
import { buildEntityRegistry } from "../entity-registry.js";
import { createDb008Rule } from "../rules/db008-no-api-representation.js";

function makeDbState(tables: string[]): LayerState {
  return {
    layer: "database",
    format: "prisma",
    sourceFile: "schema.prisma",
    extractedAt: new Date().toISOString(),
    entities: tables.map((name) => ({
      name,
      kind: "table",
      properties: [{ name: "id", type: "integer", required: true, metadata: { isRelation: false } }],
    })),
    metadata: {},
  };
}

function makeApiState(schemas: string[]): LayerState {
  return {
    layer: "api",
    format: "openapi",
    sourceFile: "openapi.yaml",
    extractedAt: new Date().toISOString(),
    entities: schemas.map((name) => ({
      name,
      kind: "schema",
      properties: [{ name: "id", type: "integer", required: true, metadata: {} }],
    })),
    metadata: {},
  };
}

describe("DB008 — DB model has no API representation", () => {
  it("fires for DB models with no matching API schema", () => {
    const db = makeDbState(["User", "AuditLog", "Session"]);
    const api = makeApiState(["User"]);
    const registry = buildEntityRegistry([db], [api]);
    const rule = createDb008Rule(registry, [api]);

    const signals = rule.detect(db, api);
    expect(signals).toHaveLength(2);
    const names = signals.map((s) => s.evidence[0].entityName);
    expect(names).toContain("AuditLog");
    expect(names).toContain("Session");
  });

  it("produces no signals when all models have API matches", () => {
    const db = makeDbState(["User", "Post"]);
    const api = makeApiState(["User", "Post"]);
    const registry = buildEntityRegistry([db], [api]);
    const rule = createDb008Rule(registry, [api]);

    const signals = rule.detect(db, api);
    expect(signals).toHaveLength(0);
  });

  it("uses informational severity and changeType", () => {
    const db = makeDbState(["User", "Secret"]);
    const api = makeApiState(["User"]);
    const registry = buildEntityRegistry([db], [api]);
    const rule = createDb008Rule(registry, [api]);

    const signals = rule.detect(db, api);
    expect(signals).toHaveLength(1);
    expect(signals[0].ruleId).toBe("DB008");
    expect(signals[0].severity).toBe("low");
    expect(signals[0].changeType).toBe("informational");
  });

  it("does not fire when API has no schemas", () => {
    const db = makeDbState(["User"]);
    const api: LayerState = {
      layer: "api",
      format: "openapi",
      sourceFile: "openapi.yaml",
      extractedAt: new Date().toISOString(),
      entities: [],
      metadata: {},
    };
    const registry = buildEntityRegistry([db], [api]);
    const rule = createDb008Rule(registry, [api]);

    const signals = rule.detect(db, api);
    expect(signals).toHaveLength(0);
  });

  it("includes evidence from both layers", () => {
    const db = makeDbState(["AuditLog"]);
    const api = makeApiState(["User"]);
    const registry = buildEntityRegistry([db], [api]);
    const rule = createDb008Rule(registry, [api]);

    const signals = rule.detect(db, api);
    expect(signals).toHaveLength(1);
    expect(signals[0].evidence).toHaveLength(2);
    expect(signals[0].evidence[0].layer).toBe("database");
    expect(signals[0].evidence[1].layer).toBe("api");
  });

  it("emits one signal per unmatched model across multiple specs, citing each spec", () => {
    const db = makeDbState(["User", "AuditLog"]);
    const apiV1 = { ...makeApiState(["User"]), sourceFile: "openapi-v1.yaml" };
    const apiV2 = { ...makeApiState(["Webhook"]), sourceFile: "openapi-v2.yaml" };
    const registry = buildEntityRegistry([db], [apiV1, apiV2]);
    const rule = createDb008Rule(registry, [apiV1, apiV2]);

    // Invoked once (as detectDrift does for multi-spec), not once per spec
    const signals = rule.detect(db, apiV1);

    // User matched in v1 → not unmatched; AuditLog unmatched everywhere → one signal
    expect(signals).toHaveLength(1);
    expect(signals[0].evidence[0].entityName).toBe("AuditLog");
    const apiEvidence = signals[0].evidence.filter((e) => e.layer === "api");
    expect(apiEvidence.map((e) => e.sourceFile)).toEqual([
      "openapi-v1.yaml",
      "openapi-v2.yaml",
    ]);
  });

  it("ignores specs without schemas in evidence", () => {
    const db = makeDbState(["AuditLog"]);
    const api = makeApiState(["User"]);
    const emptySpec: LayerState = {
      layer: "api",
      format: "openapi",
      sourceFile: "empty-spec.yaml",
      extractedAt: new Date().toISOString(),
      entities: [],
      metadata: {},
    };
    const registry = buildEntityRegistry([db], [api, emptySpec]);
    const rule = createDb008Rule(registry, [api, emptySpec]);

    const signals = rule.detect(db, api);
    expect(signals).toHaveLength(1);
    const apiEvidence = signals[0].evidence.filter((e) => e.layer === "api");
    expect(apiEvidence).toHaveLength(1);
    expect(apiEvidence[0].sourceFile).toBe("openapi.yaml");
  });
});
