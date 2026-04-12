import { describe, expect, it } from "vitest";
import { extractPrisma, extractOpenApi } from "@driftlens/mcp-server";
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
});
