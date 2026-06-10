import { describe, expect, it } from "vitest";
import { extractPrisma, extractOpenApi, extractTypeScript, extractDockerCompose, extractDotenv } from "@driftlens/mcp-server";
import { detectDrift } from "@driftlens/analysis";
import { fixture } from "./test-utils.js";

describe("scan integration", () => {
  it("detects DB003 for missing email field", async () => {
    const prismaResult = await extractPrisma(fixture("simple-blog.prisma"));
    expect(prismaResult.ok).toBe(true);
    if (!prismaResult.ok) return;

    const openapiResult = await extractOpenApi(
      fixture("simple-blog-openapi.yaml"),
    );
    expect(openapiResult.ok).toBe(true);
    if (!openapiResult.ok) return;

    const result = detectDrift([prismaResult.data, openapiResult.data]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // Should detect at least the missing 'email' field (DB003)
    const db003Signals = result.data.filter((s) => s.ruleId === "DB003");
    expect(db003Signals.length).toBeGreaterThanOrEqual(1);

    const emailSignal = db003Signals.find((s) =>
      s.description.includes("email"),
    );
    expect(emailSignal).toBeDefined();
    expect(emailSignal!.changeType).toBe("potentially_breaking");
    expect(emailSignal!.confidence).toBe(1.0);
  });

  it("detects no drift with consistent fixtures", async () => {
    const prismaResult = await extractPrisma(fixture("simple-blog.prisma"));
    expect(prismaResult.ok).toBe(true);
    if (!prismaResult.ok) return;

    const openapiResult = await extractOpenApi(
      fixture("consistent-blog-openapi.yaml"),
    );
    expect(openapiResult.ok).toBe(true);
    if (!openapiResult.ok) return;

    const result = detectDrift([prismaResult.data, openapiResult.data]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // DB003: With consistent spec, email is present — but 'role' is still missing from OpenAPI
    // DB002: nullable mismatches may exist
    // So we check that specifically no DB003 for 'email'
    const emailSignals = result.data.filter(
      (s) => s.ruleId === "DB003" && s.description.includes("email"),
    );
    expect(emailSignals).toHaveLength(0);
  });

  it("detects 3-layer drift with DB + API + Frontend fixtures", async () => {
    const prismaResult = await extractPrisma(fixture("simple-blog.prisma"));
    expect(prismaResult.ok).toBe(true);
    if (!prismaResult.ok) return;

    const openapiResult = await extractOpenApi(fixture("simple-blog-openapi.yaml"));
    expect(openapiResult.ok).toBe(true);
    if (!openapiResult.ok) return;

    const tsResult = await extractTypeScript(fixture("drifted-blog-types.ts"));
    expect(tsResult.ok).toBe(true);
    if (!tsResult.ok) return;

    const result = detectDrift([prismaResult.data, openapiResult.data, tsResult.data]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const ruleIds = result.data.map((s) => s.ruleId);

    // DB→API: email missing from API spec (DB003)
    expect(ruleIds).toContain("DB003");

    // API→Frontend: avatar in frontend not in API (API002)
    expect(ruleIds).toContain("API002");

    // DB→Frontend: MODERATOR missing from frontend enum (DB005)
    expect(ruleIds).toContain("DB005");

    // Verify signal count is reasonable
    expect(result.data.length).toBeGreaterThanOrEqual(3);
  });

  it("detects 4-layer drift with DB + API + Frontend + Infra fixtures", async () => {
    const prismaResult = await extractPrisma(fixture("simple-blog.prisma"));
    expect(prismaResult.ok).toBe(true);
    if (!prismaResult.ok) return;

    const openapiResult = await extractOpenApi(fixture("simple-blog-openapi.yaml"));
    expect(openapiResult.ok).toBe(true);
    if (!openapiResult.ok) return;

    const tsResult = await extractTypeScript(fixture("drifted-blog-types.ts"));
    expect(tsResult.ok).toBe(true);
    if (!tsResult.ok) return;

    const composeResult = await extractDockerCompose(fixture("simple-blog-compose.yaml"));
    expect(composeResult.ok).toBe(true);
    if (!composeResult.ok) return;

    expect(composeResult.data.layer).toBe("infrastructure");
    expect(composeResult.data.entities.length).toBeGreaterThan(0);

    const result = detectDrift([
      prismaResult.data,
      openapiResult.data,
      tsResult.data,
      composeResult.data,
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const ruleIds = result.data.map((s) => s.ruleId);

    // All 3-layer rules should still fire
    expect(ruleIds).toContain("DB003");
    expect(ruleIds).toContain("API002");
    expect(ruleIds).toContain("DB005");

    // 4 layers extracted successfully
    expect(
      [prismaResult.data, openapiResult.data, tsResult.data, composeResult.data]
        .map((l) => l.layer),
    ).toEqual(["database", "api", "frontend", "infrastructure"]);
  });

  it("extracts dotenv infrastructure layer", async () => {
    const result = await extractDotenv(fixture("simple-blog.env"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.layer).toBe("infrastructure");
    expect(result.data.format).toBe("dotenv");
    expect(result.data.entities).toHaveLength(1);
    expect(result.data.entities[0].properties.length).toBeGreaterThan(0);
  });

  it("detects minimal drift with consistent 3-layer fixtures", async () => {
    const prismaResult = await extractPrisma(fixture("simple-blog.prisma"));
    expect(prismaResult.ok).toBe(true);
    if (!prismaResult.ok) return;

    const openapiResult = await extractOpenApi(fixture("consistent-blog-openapi.yaml"));
    expect(openapiResult.ok).toBe(true);
    if (!openapiResult.ok) return;

    const tsResult = await extractTypeScript(fixture("simple-blog-types.ts"));
    expect(tsResult.ok).toBe(true);
    if (!tsResult.ok) return;

    const result = detectDrift([prismaResult.data, openapiResult.data, tsResult.data]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // No DB005 enum drift — frontend enum matches DB enum
    const enumSignals = result.data.filter((s) => s.ruleId === "DB005");
    expect(enumSignals).toHaveLength(0);
  });
});
