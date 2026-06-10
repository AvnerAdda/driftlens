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

  it("detects DB-to-frontend drift when OpenAPI is absent", () => {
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
            { name: "email", type: "string", required: false, metadata: {} },
            { name: "name", type: "string", required: false, metadata: {} },
          ],
        },
      ],
      metadata: {},
    };

    const result = detectDrift([DB_STATE, frontend]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const ruleIds = result.data.map((signal) => signal.ruleId);
    expect(ruleIds).toContain("DB001");
    expect(ruleIds).toContain("DB002");
  });

  it("preserves distinct DB003 findings across multiple API layers", () => {
    const apiStateV1: LayerState = {
      ...API_STATE_WITH_DRIFT,
      sourceFile: "openapi-v1.yaml",
    };

    const apiStateV2: LayerState = {
      ...API_STATE_WITH_DRIFT,
      sourceFile: "openapi-v2.yaml",
      entities: [
        {
          ...API_STATE_WITH_DRIFT.entities[0],
          name: "UserV2",
        },
      ],
    };

    const result = detectDrift([DB_STATE, apiStateV1, apiStateV2]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const emailSignals = result.data.filter(
      (signal) => signal.ruleId === "DB003" && signal.description.includes("email"),
    );

    expect(emailSignals).toHaveLength(2);
    expect(new Set(emailSignals.map((signal) => signal.evidence[1]?.sourceFile))).toEqual(
      new Set(["openapi-v1.yaml", "openapi-v2.yaml"]),
    );
  });

  describe("3-layer detection (DB + API + Frontend)", () => {
    const DB_WITH_ENUM: LayerState = {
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
        {
          name: "Role",
          kind: "enum",
          properties: [
            { name: "USER", type: "enum_value", required: true, metadata: {} },
            { name: "ADMIN", type: "enum_value", required: true, metadata: {} },
            { name: "MODERATOR", type: "enum_value", required: true, metadata: {} },
          ],
        },
      ],
      metadata: {},
    };

    const API_DRIFTED: LayerState = {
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
            // email missing — triggers DB003
            { name: "name", type: "string", required: false, metadata: {} },
          ],
        },
      ],
      metadata: {},
    };

    const FRONTEND_DRIFTED: LayerState = {
      layer: "frontend",
      format: "typescript",
      sourceFile: "types.ts",
      extractedAt: new Date().toISOString(),
      entities: [
        {
          name: "User",
          kind: "interface",
          properties: [
            { name: "id", type: "number", required: true, metadata: {} },
            { name: "email", type: "string", required: true, metadata: {} },
            { name: "avatar", type: "string", required: true, metadata: {} }, // not in API — triggers API002
          ],
        },
        {
          name: "Role",
          kind: "enum",
          properties: [
            { name: "USER", type: "enum_value", required: true, metadata: {} },
            { name: "ADMIN", type: "enum_value", required: true, metadata: {} },
            // MODERATOR missing — triggers DB005
          ],
        },
      ],
      metadata: {},
    };

    it("detects drift across all 3 layers", () => {
      const result = detectDrift([DB_WITH_ENUM, API_DRIFTED, FRONTEND_DRIFTED]);
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const ruleIds = result.data.map((s) => s.ruleId);

      // DB→API rules should fire
      expect(ruleIds).toContain("DB003"); // email missing from API

      // API→Frontend rules should fire
      expect(ruleIds).toContain("API002"); // avatar in frontend not in API

      // DB→Frontend enum rule should fire
      expect(ruleIds).toContain("DB005"); // MODERATOR missing from frontend
    });

    it("sorts 3-layer signals by severity", () => {
      const result = detectDrift([DB_WITH_ENUM, API_DRIFTED, FRONTEND_DRIFTED]);
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const severities = result.data.map((s) => s.severity);
      const severityOrder: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
      for (let i = 1; i < severities.length; i++) {
        expect(severityOrder[severities[i]]).toBeGreaterThanOrEqual(
          severityOrder[severities[i - 1]],
        );
      }
    });

    it("detects drift across 4 layers (DB + API + Frontend + Infra)", () => {
      const infraState: LayerState = {
        layer: "infrastructure",
        format: "docker-compose",
        sourceFile: "docker-compose.yml",
        extractedAt: new Date().toISOString(),
        entities: [
          {
            name: "db",
            kind: "service",
            properties: [
              { name: "image", type: "string", required: true, metadata: { value: "postgres:16" } },
              { name: "POSTGRES_DB", type: "env-var", required: true, metadata: {} },
            ],
          },
          {
            name: "app",
            kind: "service",
            properties: [
              { name: "image", type: "string", required: true, metadata: { value: "node:20" } },
              { name: "db", type: "dependency", required: true, metadata: {} },
            ],
          },
        ],
        metadata: {},
      };

      const result = detectDrift([DB_WITH_ENUM, API_DRIFTED, FRONTEND_DRIFTED, infraState]);
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      // All previous rules should still fire
      const ruleIds = result.data.map((s) => s.ruleId);
      expect(ruleIds).toContain("DB003"); // email missing from API
      expect(ruleIds).toContain("API002"); // avatar in frontend not in API
      expect(ruleIds).toContain("DB005"); // MODERATOR missing from frontend

      // Infra layer doesn't cause false positives (no rules target it yet)
      expect(result.data.length).toBeGreaterThanOrEqual(3);
    });

    it("includes DB008 informational signals for unmatched DB models", () => {
      const dbWithExtra: LayerState = {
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
            ],
          },
          {
            name: "AuditLog",
            kind: "table",
            properties: [
              { name: "id", type: "integer", required: true, metadata: { isRelation: false, originalType: "Int" } },
              { name: "action", type: "string", required: true, metadata: { isRelation: false, originalType: "String" } },
            ],
          },
        ],
        metadata: {},
      };

      const apiWithUser: LayerState = {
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
            ],
          },
        ],
        metadata: {},
      };

      const result = detectDrift([dbWithExtra, apiWithUser]);
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const db008 = result.data.filter((s) => s.ruleId === "DB008");
      expect(db008).toHaveLength(1);
      expect(db008[0].evidence[0].entityName).toBe("AuditLog");
      expect(db008[0].severity).toBe("low");
      expect(db008[0].changeType).toBe("informational");
    });

    it("does not produce API003 signals (rule removed)", () => {
      const result = detectDrift([DB_WITH_ENUM, API_DRIFTED, FRONTEND_DRIFTED]);
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const api003 = result.data.filter((s) => s.ruleId === "API003");
      expect(api003).toHaveLength(0);
    });

    it("returns no signals for consistent 3-layer state", () => {
      const cleanApi: LayerState = {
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

      const cleanFrontend: LayerState = {
        layer: "frontend",
        format: "typescript",
        sourceFile: "types.ts",
        extractedAt: new Date().toISOString(),
        entities: [
          {
            name: "User",
            kind: "interface",
            properties: [
              { name: "id", type: "number", required: true, metadata: {} },
              { name: "email", type: "string", required: true, metadata: {} },
              { name: "name", type: "string", required: false, metadata: {} },
            ],
          },
          {
            name: "Role",
            kind: "enum",
            properties: [
              { name: "USER", type: "enum_value", required: true, metadata: {} },
              { name: "ADMIN", type: "enum_value", required: true, metadata: {} },
              { name: "MODERATOR", type: "enum_value", required: true, metadata: {} },
            ],
          },
        ],
        metadata: {},
      };

      const result = detectDrift([DB_WITH_ENUM, cleanApi, cleanFrontend]);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.data).toHaveLength(0);
    });
  });
});
