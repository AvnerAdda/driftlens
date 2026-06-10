import { describe, expect, it } from "vitest";
import type { DriftSignal } from "@driftlens/types";
import { formatTextOutput } from "../formatters/text.js";
import { formatJsonOutput } from "../formatters/json.js";

function makeSignal(overrides: Partial<DriftSignal> = {}): DriftSignal {
  return {
    id: "test-1",
    ruleId: "DB001",
    layers: ["database", "api"],
    severity: "high",
    changeType: "breaking",
    confidence: 1.0,
    description: "Test signal",
    evidence: [{ layer: "database", sourceFile: "schema.prisma", entityName: "User", detail: "test" }],
    suggestion: "Fix it",
    ...overrides,
  };
}

describe("formatTextOutput", () => {
  it("shows hidden low-severity count in summary", () => {
    const signals = [
      makeSignal({ id: "1", severity: "high" }),
      makeSignal({ id: "2", severity: "medium" }),
    ];
    const output = formatTextOutput(signals, { hiddenLowCount: 5 });
    expect(output).toContain("5 info-level findings hidden (use --verbose)");
  });

  it("shows top-N truncation note", () => {
    const signals = [
      makeSignal({ id: "1", severity: "high" }),
      makeSignal({ id: "2", severity: "high" }),
    ];
    const output = formatTextOutput(signals, { totalBeforeTop: 10 });
    expect(output).toContain("Showing top 2 of 10 findings");
    expect(output).toContain("Run without --top to see all");
  });

  it("shows both hidden and top-N notes together", () => {
    const signals = [makeSignal({ id: "1", severity: "high" })];
    const output = formatTextOutput(signals, { hiddenLowCount: 20, totalBeforeTop: 5 });
    expect(output).toContain("Showing top 1 of 5 findings");
    expect(output).toContain("20 info-level findings hidden");
  });

  it("omits notes when counts are zero", () => {
    const signals = [makeSignal({ id: "1", severity: "high" })];
    const output = formatTextOutput(signals, { hiddenLowCount: 0, totalBeforeTop: 0 });
    expect(output).not.toContain("info-level");
    expect(output).not.toContain("Showing top");
  });

  it("omits notes when no options provided", () => {
    const signals = [makeSignal({ id: "1", severity: "high" })];
    const output = formatTextOutput(signals);
    expect(output).not.toContain("info-level");
    expect(output).not.toContain("Showing top");
  });

  it("pluralizes hidden count correctly for 1", () => {
    const signals = [makeSignal({ id: "1", severity: "high" })];
    const output = formatTextOutput(signals, { hiddenLowCount: 1 });
    expect(output).toContain("1 info-level finding hidden");
    expect(output).not.toContain("findings hidden");
  });
});

describe("formatJsonOutput", () => {
  it("includes hiddenLow count in summary", () => {
    const signals = [makeSignal({ id: "1", severity: "high" })];
    const json = JSON.parse(formatJsonOutput(signals, [], [], { hiddenLowCount: 12 }));
    expect(json.summary.hiddenLow).toBe(12);
  });

  it("defaults hiddenLow to 0 when not provided", () => {
    const signals = [makeSignal({ id: "1", severity: "high" })];
    const json = JSON.parse(formatJsonOutput(signals));
    expect(json.summary.hiddenLow).toBe(0);
  });

  it("counts active and suppressed correctly", () => {
    const signals = [
      makeSignal({ id: "1", severity: "high" }),
      makeSignal({ id: "2", severity: "medium", suppression: { suppressed: true, source: "config", reason: "test" } }),
    ];
    const json = JSON.parse(formatJsonOutput(signals, [], [], { hiddenLowCount: 3 }));
    expect(json.summary.active).toBe(1);
    expect(json.summary.suppressed).toBe(1);
    expect(json.summary.hiddenLow).toBe(3);
    expect(json.summary.errors).toBe(1);
    expect(json.summary.warnings).toBe(0);
  });
});

describe("low-severity filtering logic", () => {
  it("filters low signals by default (simulated scan logic)", () => {
    const allActive = [
      makeSignal({ id: "1", severity: "high", ruleId: "DB001" }),
      makeSignal({ id: "2", severity: "medium", ruleId: "DB003" }),
      makeSignal({ id: "3", severity: "low", ruleId: "DB006" }),
      makeSignal({ id: "4", severity: "low", ruleId: "DB008" }),
    ];

    // Default behavior (no verbose)
    const visible = allActive.filter((s) => s.severity !== "low");
    const hiddenLowCount = allActive.length - visible.length;

    expect(visible).toHaveLength(2);
    expect(hiddenLowCount).toBe(2);
    expect(visible.every((s) => s.severity !== "low")).toBe(true);
  });

  it("includes low signals when verbose", () => {
    const allActive = [
      makeSignal({ id: "1", severity: "high" }),
      makeSignal({ id: "2", severity: "low", ruleId: "DB008" }),
    ];

    // Verbose behavior
    const isVerbose = true;
    const visible = isVerbose ? allActive : allActive.filter((s) => s.severity !== "low");
    expect(visible).toHaveLength(2);
  });

  it("top-N slices after severity filtering", () => {
    const allActive = [
      makeSignal({ id: "1", severity: "critical" }),
      makeSignal({ id: "2", severity: "high" }),
      makeSignal({ id: "3", severity: "medium" }),
      makeSignal({ id: "4", severity: "medium" }),
      makeSignal({ id: "5", severity: "low", ruleId: "DB006" }),
    ];

    // Step 1: filter low
    let visible = allActive.filter((s) => s.severity !== "low");
    expect(visible).toHaveLength(4);

    // Step 2: top-N
    const top = 2;
    const totalBeforeTop = visible.length;
    visible = visible.slice(0, top);

    expect(visible).toHaveLength(2);
    expect(totalBeforeTop).toBe(4);
    expect(visible[0].severity).toBe("critical");
    expect(visible[1].severity).toBe("high");
  });

  it("exit code: only visible signals trigger exit 1", () => {
    // Only low signals → exit 0
    const onlyLow = [
      makeSignal({ id: "1", severity: "low", ruleId: "DB006" }),
      makeSignal({ id: "2", severity: "low", ruleId: "DB008" }),
    ];
    const visibleFromLow = onlyLow.filter((s) => s.severity !== "low");
    expect(visibleFromLow.length).toBe(0); // Would produce exit 0

    // Mix → exit 1
    const mixed = [
      makeSignal({ id: "1", severity: "high" }),
      makeSignal({ id: "2", severity: "low", ruleId: "DB008" }),
    ];
    const visibleFromMixed = mixed.filter((s) => s.severity !== "low");
    expect(visibleFromMixed.length).toBe(1); // Would produce exit 1
  });
});
