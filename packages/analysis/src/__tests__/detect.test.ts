import { describe, expect, it } from "vitest";
import type { LayerState } from "@driftlens/types";
import { detectDrift } from "../detect.js";

const DB_STATE: LayerState = {
  layer: "database",
  format: "prisma",
  sourceFile: "schema.prisma",
  extractedAt: new Date().toISOString(),
  entities: [
    {
      name: "User",
      kind: "table",
      properties: [
        { name: "id", type: "integer", required: true, metadata: { isRelation: false, originalType: "Int" } },
        { name: "email", type: "string", required: true, metadata: { isRelation: false, originalType: "String" } },
        { name: "name", type: "string", required: false, metadata: { isRelation: false, originalType: "String" } },
      ],
    },
  ],
  metadata: {},
};

const API_STATE_WITH_DRIFT: LayerState = {
  layer: "api",
  format: "openapi",
  sourceFile: "openapi.yaml",
  extractedAt: new Date().toISOString(),
  entities: [
    {
      name: "User",
      kind: "schema",
      properties: [
        { name: "id", type: "integer", required: true, metadata: {} },
        // email is missing — DB003
        { name: "name", type: "string", required: true, metadata: {} }, // required mismatch — DB002
      ],
    },
  ],
  metadata: {},
};

const API_STATE_CLEAN: LayerState = {
  layer: "api",
  format: "openapi",
  sourceFile: "openapi.yaml",
  extractedAt: new Date().toISOString(),
  entities: [
    {
      name: "User",
      kind: "schema",
      properties: [
        { name: "id", type: "integer", required: true, metadata: {} },
        { name: "email", type: "string", required: true, metadata: {} },
        { name: "name", type: "string", required: false, metadata: {} },
      ],
    },
  ],
  metadata: {},
};

describe("detectDrift", () => {
  it("returns ok with signals for drifting layers", () => {
    const result = detectDrift([DB_STATE, API_STATE_WITH_DRIFT]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.length).toBeGreaterThan(0);

    const ruleIds = result.data.map((s) => s.ruleId);
    expect(ruleIds).toContain("DB002");
    expect(ruleIds).toContain("DB003");
  });

  it("returns ok with empty array for clean layers", () => {
    const result = detectDrift([DB_STATE, API_STATE_CLEAN]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data).toHaveLength(0);
  });

  it("sorts signals by severity (high before medium)", () => {
    const result = detectDrift([DB_STATE, API_STATE_WITH_DRIFT]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const severities = result.data.map((s) => s.severity);
    const highIdx = severities.indexOf("high");
    const medIdx = severities.indexOf("medium");
    if (highIdx !== -1 && medIdx !== -1) {
      expect(highIdx).toBeLessThan(medIdx);
    }
  });

  it("returns ok with empty array when no layers provided", () => {
    const result = detectDrift([]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toHaveLength(0);
  });

  it("returns ok with empty array for single layer (no cross-layer comparison)", () => {
    const result = detectDrift([DB_STATE]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toHaveLength(0);
  });
});
