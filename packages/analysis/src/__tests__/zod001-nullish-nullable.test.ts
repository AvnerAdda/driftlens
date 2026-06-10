import { describe, expect, it } from "vitest";
import type { LayerState } from "@driftlens/types";
import { zod001NullishNullable } from "../rules/zod001-nullish-nullable.js";

function makePrismaLayer(fields: Array<{ name: string; type: string; required: boolean; isRelation?: boolean }>): LayerState {
  return {
    layer: "database",
    format: "prisma",
    sourceFile: "/project/prisma/schema.prisma",
    extractedAt: new Date().toISOString(),
    entities: [
      {
        name: "User",
        kind: "table",
        properties: fields.map((f) => ({
          name: f.name,
          type: f.type,
          required: f.required,
          metadata: { isRelation: f.isRelation ?? false },
        })),
      },
    ],
    metadata: {},
  };
}

function makeZodLayer(fields: Array<{ name: string; type: string; required: boolean; nullable: boolean; nullish: boolean; originalZodType?: string }>): LayerState {
  return {
    layer: "frontend",
    format: "zod",
    sourceFile: "/project/src/schemas.ts",
    extractedAt: new Date().toISOString(),
    entities: [
      {
        name: "User",
        kind: "schema",
        properties: fields.map((f) => ({
          name: f.name,
          type: f.type,
          required: f.required,
          metadata: {
            nullable: f.nullable,
            nullish: f.nullish,
            isArray: false,
            originalZodType: f.originalZodType ?? "z.string()",
          },
        })),
      },
    ],
    metadata: {},
  };
}

describe("ZOD001: nullish vs nullable", () => {
  it("fires when Prisma nullable field uses .nullish() in Zod", () => {
    const prisma = makePrismaLayer([
      { name: "id", type: "integer", required: true },
      { name: "bio", type: "string", required: false }, // nullable
    ]);
    const zod = makeZodLayer([
      { name: "id", type: "number", required: true, nullable: false, nullish: false },
      { name: "bio", type: "string", required: false, nullable: true, nullish: true, originalZodType: "z.string().nullish()" },
    ]);

    const signals = zod001NullishNullable.detect(prisma, zod);
    expect(signals).toHaveLength(1);
    expect(signals[0].ruleId).toBe("ZOD001");
    expect(signals[0].description).toContain("bio");
    expect(signals[0].description).toContain("nullish");
    expect(signals[0].suggestion).toContain(".nullable()");
  });

  it("is silent when Prisma nullable field uses .nullable() in Zod", () => {
    const prisma = makePrismaLayer([
      { name: "bio", type: "string", required: false },
    ]);
    const zod = makeZodLayer([
      { name: "bio", type: "string", required: false, nullable: true, nullish: false, originalZodType: "z.string().nullable()" },
    ]);

    const signals = zod001NullishNullable.detect(prisma, zod);
    expect(signals).toHaveLength(0);
  });

  it("is silent when Prisma field is required (not nullable)", () => {
    const prisma = makePrismaLayer([
      { name: "name", type: "string", required: true },
    ]);
    const zod = makeZodLayer([
      { name: "name", type: "string", required: true, nullable: false, nullish: false },
    ]);

    const signals = zod001NullishNullable.detect(prisma, zod);
    expect(signals).toHaveLength(0);
  });

  it("is silent for non-Zod frontend layers", () => {
    const prisma = makePrismaLayer([
      { name: "bio", type: "string", required: false },
    ]);
    const tsLayer: LayerState = {
      layer: "frontend",
      format: "typescript", // NOT zod
      sourceFile: "/project/types.ts",
      extractedAt: new Date().toISOString(),
      entities: [
        {
          name: "User",
          kind: "interface",
          properties: [
            { name: "bio", type: "string", required: false, metadata: { nullable: true, nullish: true } },
          ],
        },
      ],
      metadata: {},
    };

    const signals = zod001NullishNullable.detect(prisma, tsLayer);
    expect(signals).toHaveLength(0);
  });

  it("ignores relation fields", () => {
    const prisma = makePrismaLayer([
      { name: "posts", type: "Post", required: false, isRelation: true },
    ]);
    const zod = makeZodLayer([
      { name: "posts", type: "object", required: false, nullable: true, nullish: true },
    ]);

    const signals = zod001NullishNullable.detect(prisma, zod);
    expect(signals).toHaveLength(0);
  });

  it("has correct metadata", () => {
    expect(zod001NullishNullable.id).toBe("ZOD001");
    expect(zod001NullishNullable.sourceLayers).toContain("database");
    expect(zod001NullishNullable.targetLayers).toContain("frontend");
    expect(zod001NullishNullable.changeType).toBe("potentially_breaking");
  });
});
