import { describe, expect, it } from "vitest";
import type { LayerState } from "@driftlens/types";
import { buildEntityRegistry } from "../entity-registry.js";

function makeDbLayer(models: Array<{ name: string; props?: string[] }>): LayerState {
  return {
    layer: "database",
    format: "prisma",
    sourceFile: "schema.prisma",
    extractedAt: new Date().toISOString(),
    entities: models.map((m) => ({
      name: m.name,
      kind: "table" as const,
      properties: (m.props ?? ["id", "name"]).map((p) => ({
        name: p,
        type: "string",
        required: true,
        metadata: { isRelation: false },
      })),
    })),
    metadata: {},
  };
}

function makeApiLayer(
  schemas: Array<{ name: string; props?: string[] }>,
  sourceFile = "openapi.yaml",
): LayerState {
  return {
    layer: "api",
    format: "openapi",
    sourceFile,
    extractedAt: new Date().toISOString(),
    entities: schemas.map((s) => ({
      name: s.name,
      kind: "schema" as const,
      properties: (s.props ?? ["id", "name"]).map((p) => ({
        name: p,
        type: "string",
        required: true,
        metadata: {},
      })),
    })),
    metadata: {},
  };
}

const BOOKING_PROPS = ["id", "uid", "title", "startTime", "endTime", "attendees"];

describe("entity registry — versioned suffix matching", () => {
  it("matches versioned read-side DTOs: BookingOutput_2024_08_13 → Booking", () => {
    const db = makeDbLayer([{ name: "Booking", props: BOOKING_PROPS }]);
    const api = makeApiLayer([
      { name: "BookingOutput_2024_08_13", props: ["id", "uid", "title", "startTime", "endTime"] },
    ]);

    const registry = buildEntityRegistry([db], [api]);
    expect(registry.getApiMatch("Booking")?.name).toBe("BookingOutput_2024_08_13");
    expect(registry.unmatchedDbModels).toHaveLength(0);
  });

  it("matches versioned exact-core names: DestinationCalendar_2024_06_14", () => {
    const db = makeDbLayer([
      { name: "DestinationCalendar", props: ["id", "integration", "externalId", "userId"] },
    ]);
    const api = makeApiLayer([
      { name: "DestinationCalendar_2024_06_14", props: ["id", "integration", "externalId"] },
    ]);

    const registry = buildEntityRegistry([db], [api]);
    expect(registry.getApiMatch("DestinationCalendar")?.name).toBe(
      "DestinationCalendar_2024_06_14",
    );
  });

  it("prefers the unversioned exact match when both exist", () => {
    const db = makeDbLayer([{ name: "Booking", props: BOOKING_PROPS }]);
    const api = makeApiLayer([
      { name: "BookingOutput_2024_08_13", props: ["id", "uid", "title"] },
      { name: "Booking", props: ["id", "uid", "title", "startTime"] },
    ]);

    const registry = buildEntityRegistry([db], [api]);
    expect(registry.getApiMatch("Booking")?.name).toBe("Booking");
  });

  it("does not match versioned DTOs with no field overlap", () => {
    const db = makeDbLayer([{ name: "Booking", props: BOOKING_PROPS }]);
    const api = makeApiLayer([
      { name: "BookingOutput_2024_08_13", props: ["status", "data", "error"] },
    ]);

    const registry = buildEntityRegistry([db], [api]);
    expect(registry.getApiMatch("Booking")).toBeUndefined();
  });
});

describe("entity registry — multi-spec scoping", () => {
  it("matches per spec and scopes lookups by target source file", () => {
    const db = makeDbLayer([{ name: "Contact", props: ["id", "email", "workspaceId"] }]);
    const v2 = makeApiLayer(
      [{ name: "contact", props: ["id", "email", "workspaceId"] }],
      "openapi-v2.yaml",
    );
    const v3 = makeApiLayer(
      [{ name: "contact", props: ["id", "email"] }],
      "openapi-v3.yaml",
    );

    const registry = buildEntityRegistry([db], [v2, v3]);

    // Each spec resolves to its own entity instance
    expect(registry.getApiMatch("Contact", "openapi-v2.yaml")).toBe(v2.entities[0]);
    expect(registry.getApiMatch("Contact", "openapi-v3.yaml")).toBe(v3.entities[0]);
    // A spec without the entity returns nothing
    const empty = makeApiLayer([], "openapi-v1.yaml");
    const registry2 = buildEntityRegistry([db], [v2, empty]);
    expect(registry2.getApiMatch("Contact", "openapi-v1.yaml")).toBeUndefined();
    // Unscoped lookup falls back to any spec
    expect(registry.getApiMatch("Contact")?.name).toBe("contact");
  });

  it("counts a model as unmatched only when no spec matches it", () => {
    const db = makeDbLayer([
      { name: "Contact", props: ["id", "email"] },
      { name: "AuditLog", props: ["id", "action"] },
    ]);
    const v2 = makeApiLayer([{ name: "contact", props: ["id", "email"] }], "openapi-v2.yaml");
    const v3 = makeApiLayer([{ name: "webhook", props: ["id", "url"] }], "openapi-v3.yaml");

    const registry = buildEntityRegistry([db], [v2, v3]);
    expect(registry.unmatchedDbModels.map((m) => m.name)).toEqual(["AuditLog"]);
  });
});
