import { describe, expect, it } from "vitest";
import type { Entity, LayerState } from "@driftlens/types";
import { findMatchingEntity, findMatchingProperty } from "../entity-resolution.js";

function makeEntity(
  name: string,
  kind: string,
  props: Array<{ name: string; type?: string }>,
  metadata: Record<string, unknown> = {},
): Entity {
  return {
    name,
    kind,
    metadata,
    properties: props.map((p) => ({
      name: p.name,
      type: p.type ?? "string",
      required: true,
      metadata: {},
    })),
  };
}

function makeLayer(layer: "api" | "frontend", entities: Entity[], format?: string): LayerState {
  return {
    layer,
    format: format ?? (layer === "api" ? "openapi" : "typescript"),
    sourceFile: layer === "api" ? "openapi.yaml" : "types.ts",
    extractedAt: new Date().toISOString(),
    entities,
    metadata: {},
  };
}

describe("findMatchingProperty type-compatibility gate", () => {
  // Cal.com regression: API boolean 'primary' fuzzy-matched DB string 'primaryEmail'
  // (Dice 0.706), suppressing a true DB004
  it("rejects fuzzy matches with incompatible types", () => {
    const dbModel = makeEntity("DestinationCalendar", "table", [
      { name: "primaryEmail", type: "string" },
    ]);

    const match = findMatchingProperty("primary", dbModel, {
      sourceType: "boolean",
      sourceLayer: "api",
      targetLayer: "database",
    });
    expect(match).toBeUndefined();
  });

  it("keeps fuzzy matches with compatible types", () => {
    const apiSchema = makeEntity("Stats", "schema", [
      { name: "subscribersCount", type: "integer" },
    ]);

    const match = findMatchingProperty("subscriberCount", apiSchema, {
      sourceType: "integer",
      sourceLayer: "database",
      targetLayer: "api",
    });
    expect(match?.name).toBe("subscribersCount");
  });

  it("rejects qualifier-only fuzzy matches even when types are compatible", () => {
    const dbModel = makeEntity("DestinationCalendar", "table", [
      { name: "integration", type: "string" },
    ]);

    const match = findMatchingProperty("integrationTitle", dbModel, {
      sourceType: "string",
      sourceLayer: "api",
      targetLayer: "database",
    });
    expect(match).toBeUndefined();
  });

  it("rejects identifier fields matched to timestamp fields", () => {
    const apiSchema = makeEntity("TaskItem", "schema", [
      { name: "updatedAt", type: "string" },
    ]);

    const match = findMatchingProperty("updatedById", apiSchema, {
      sourceType: "string",
      sourceLayer: "database",
      targetLayer: "api",
    });
    expect(match).toBeUndefined();
  });

  it("rejects middle-qualifier matches like frameworkInstanceId to frameworkId", () => {
    const frontendType = makeEntity("Requirement", "type", [
      { name: "frameworkId", type: "string" },
    ]);

    const match = findMatchingProperty("frameworkInstanceId", frontendType, {
      sourceType: "string",
      sourceLayer: "database",
      targetLayer: "frontend",
    });
    expect(match).toBeUndefined();
  });

  it("rejects same-prefix fuzzy matches with extra trailing mode tokens", () => {
    const apiSchema = makeEntity("Survey", "schema", [
      { name: "customHeadScripts", type: "string" },
    ]);

    const match = findMatchingProperty("customHeadScriptsMode", apiSchema, {
      sourceType: "string",
      sourceLayer: "database",
      targetLayer: "api",
    });
    expect(match).toBeUndefined();
  });

  it("exact matches are never gated by type", () => {
    const apiSchema = makeEntity("User", "schema", [
      { name: "age", type: "string" },
    ]);

    // exact name, incompatible type — still matches so DB001 can flag the mismatch
    const match = findMatchingProperty("age", apiSchema, {
      sourceType: "integer",
      sourceLayer: "database",
      targetLayer: "api",
    });
    expect(match?.name).toBe("age");
  });

  it("keeps non-qualifier fuzzy matches when sourceType is not provided", () => {
    const apiSchema = makeEntity("User", "schema", [
      { name: "subscribersCount", type: "integer" },
    ]);

    const match = findMatchingProperty("subscriberCount", apiSchema);
    expect(match?.name).toBe("subscribersCount");
  });
});

describe("findMatchingEntity Zod usage gate", () => {
  it("skips write/action Zod schemas during DB to frontend matching", () => {
    const dbEntity = makeEntity("ApiKey", "table", [
      { name: "id" },
      { name: "expiresAt" },
    ]);
    const frontend = makeLayer("frontend", [
      makeEntity("apiKey", "schema", [
        { name: "expiresAt", type: "enum" },
      ], { zodSchemaUsage: "write" }),
    ], "zod");

    expect(findMatchingEntity("ApiKey", frontend, dbEntity)).toBeUndefined();
  });

  it("keeps read Zod schemas eligible for DB to frontend matching", () => {
    const dbEntity = makeEntity("Customer", "table", [
      { name: "id" },
      { name: "externalId" },
    ]);
    const frontend = makeLayer("frontend", [
      makeEntity("Customer", "schema", [
        { name: "id" },
        { name: "externalId" },
      ], { zodSchemaUsage: "read" }),
    ], "zod");

    expect(findMatchingEntity("Customer", frontend, dbEntity)?.name).toBe("Customer");
  });
});

describe("findMatchingEntity meaningful-field gate", () => {
  // comp regression: DB 'FleetPolicyResult' fuzzy-matched the external Fleet API
  // 'FleetPolicy' type (Dice 0.77) on ubiquitous fields alone
  it("rejects fuzzy entity matches that share only ubiquitous fields", () => {
    const dbEntity = makeEntity("FleetPolicyResult", "table", [
      { name: "id" },
      { name: "name" },
      { name: "createdAt" },
      { name: "updatedAt" },
      { name: "memberId" },
    ]);
    const frontend = makeLayer("frontend", [
      makeEntity("FleetPolicy", "interface", [
        { name: "id" },
        { name: "name" },
        { name: "createdAt" },
        { name: "updatedAt" },
        { name: "query" },
        { name: "critical" },
      ]),
    ]);

    expect(findMatchingEntity("FleetPolicyResult", frontend, dbEntity)).toBeUndefined();
  });

  it("keeps fuzzy entity matches with meaningful shared fields", () => {
    const dbEntity = makeEntity("UserProfile", "table", [
      { name: "id" },
      { name: "biography" },
      { name: "avatarUrl" },
      { name: "timezone" },
    ]);
    const frontend = makeLayer("frontend", [
      makeEntity("UserProfiles", "interface", [
        { name: "id" },
        { name: "biography" },
        { name: "avatarUrl" },
        { name: "locale" },
      ]),
    ]);

    expect(findMatchingEntity("UserProfile", frontend, dbEntity)?.name).toBe("UserProfiles");
  });
});
