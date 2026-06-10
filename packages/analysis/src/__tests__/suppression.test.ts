import { describe, expect, it, beforeEach } from "vitest";
import { tmpdir } from "node:os";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import type { DriftSignal, DriftlensIgnore, SuppressionContext } from "@driftlens/types";
import {
  loadDriftlensIgnore,
  isSignalSuppressed,
  partitionSignals,
  generateBulkSuppressions,
  findUnusedSuppressions,
  type SuppressionStore,
} from "../suppression.js";

function makeSignal(overrides: Partial<DriftSignal> = {}): DriftSignal {
  return {
    id: "DB003-User-email",
    ruleId: "DB003",
    layers: ["database", "api"],
    severity: "medium",
    changeType: "potentially_breaking",
    confidence: 1.0,
    description: "Missing field: 'email' in 'User'",
    evidence: [
      {
        layer: "database",
        sourceFile: "/project/prisma/schema.prisma",
        entityName: "User",
        detail: "Field 'email' exists in database",
      },
      {
        layer: "api",
        sourceFile: "/project/openapi.yaml",
        entityName: "User",
        detail: "No property 'email' found",
      },
    ],
    suggestion: "Add 'email' to the API schema",
    ...overrides,
  };
}

function emptyStore(): SuppressionStore {
  return {
    ignoreFile: { suppressions: [], renames: [] },
    inlineSuppressions: [],
    bulkSuppressions: [],
    configRules: {},
  };
}

describe("loadDriftlensIgnore", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await mkdtemp(join(tmpdir(), "driftlens-test-"));
  });

  it("parses a valid .driftlensignore YAML file", async () => {
    const content = `
suppressions:
  - ruleId: DB003
    entityPattern: "User.role"
    reason: "Intentionally excluded from API"
    expires: "2026-06-01"
renames:
  - from: "startTime"
    to: "start"
    reason: "API uses shorthand"
`;
    await writeFile(join(tmpDir, ".driftlensignore"), content);
    const result = await loadDriftlensIgnore(tmpDir);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.suppressions).toHaveLength(1);
    expect(result.data.suppressions![0].ruleId).toBe("DB003");
    expect(result.data.suppressions![0].entityPattern).toBe("User.role");
    expect(result.data.renames).toHaveLength(1);
    expect(result.data.renames![0].from).toBe("startTime");
  });

  it("returns empty when no .driftlensignore exists", async () => {
    const result = await loadDriftlensIgnore(tmpDir);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.suppressions).toEqual([]);
    expect(result.data.renames).toEqual([]);
  });

  it("returns error for malformed YAML", async () => {
    await writeFile(join(tmpDir, ".driftlensignore"), "{ bad yaml :: [}");
    const result = await loadDriftlensIgnore(tmpDir);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("parse_error");
  });

  it("handles empty file", async () => {
    await writeFile(join(tmpDir, ".driftlensignore"), "");
    const result = await loadDriftlensIgnore(tmpDir);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.suppressions).toEqual([]);
  });
});

describe("isSignalSuppressed", () => {
  it("suppresses by ruleId match in ignore file", () => {
    const store = emptyStore();
    store.ignoreFile.suppressions = [
      { ruleId: "DB003", reason: "Intentional" },
    ];

    const signal = makeSignal();
    const ctx = isSignalSuppressed(signal, store);
    expect(ctx.suppressed).toBe(true);
    expect(ctx.source).toBe("ignore-file");
    expect(ctx.reason).toBe("Intentional");
  });

  it("matches entity pattern", () => {
    const store = emptyStore();
    store.ignoreFile.suppressions = [
      { ruleId: "DB003", entityPattern: "User.email" },
    ];

    const signal = makeSignal();
    const ctx = isSignalSuppressed(signal, store);
    expect(ctx.suppressed).toBe(true);
  });

  it("does not suppress when entity pattern does not match", () => {
    const store = emptyStore();
    store.ignoreFile.suppressions = [
      { ruleId: "DB003", entityPattern: "Post.title" },
    ];

    const signal = makeSignal();
    const ctx = isSignalSuppressed(signal, store);
    expect(ctx.suppressed).toBe(false);
  });

  it("does not suppress expired entries", () => {
    const store = emptyStore();
    store.ignoreFile.suppressions = [
      { ruleId: "DB003", expires: "2020-01-01" },
    ];

    const signal = makeSignal();
    const ctx = isSignalSuppressed(signal, store);
    expect(ctx.suppressed).toBe(false);
  });

  it("suppresses non-expired entries", () => {
    const store = emptyStore();
    store.ignoreFile.suppressions = [
      { ruleId: "DB003", expires: "2099-12-31" },
    ];

    const signal = makeSignal();
    const ctx = isSignalSuppressed(signal, store);
    expect(ctx.suppressed).toBe(true);
  });

  it("suppresses by config rule 'off'", () => {
    const store = emptyStore();
    store.configRules = { DB003: "off" };

    const signal = makeSignal();
    const ctx = isSignalSuppressed(signal, store);
    expect(ctx.suppressed).toBe(true);
    expect(ctx.source).toBe("config");
  });

  it("does not suppress when config rule is 'error' or 'warn'", () => {
    const store = emptyStore();
    store.configRules = { DB003: "error" };

    const signal = makeSignal();
    const ctx = isSignalSuppressed(signal, store);
    expect(ctx.suppressed).toBe(false);
  });

  it("inline suppression takes priority over ignore-file", () => {
    const store = emptyStore();
    store.inlineSuppressions = [
      { filePath: "/project/prisma/schema.prisma", ruleId: "DB003", reason: "inline reason" },
    ];
    store.ignoreFile.suppressions = [
      { ruleId: "DB003", reason: "ignore-file reason" },
    ];

    const signal = makeSignal();
    const ctx = isSignalSuppressed(signal, store);
    expect(ctx.suppressed).toBe(true);
    expect(ctx.source).toBe("inline");
    expect(ctx.reason).toBe("inline reason");
  });

  it("returns not-suppressed for unmatched signals", () => {
    const store = emptyStore();
    store.ignoreFile.suppressions = [
      { ruleId: "DB001" },
    ];

    const signal = makeSignal({ ruleId: "DB003" });
    const ctx = isSignalSuppressed(signal, store);
    expect(ctx.suppressed).toBe(false);
  });

  it("suppresses via bulk suppressions", () => {
    const store = emptyStore();
    store.bulkSuppressions = [
      { ruleId: "DB003", entityPattern: "User", count: 1, addedAt: "2026-01-01" },
    ];

    const signal = makeSignal();
    const ctx = isSignalSuppressed(signal, store);
    expect(ctx.suppressed).toBe(true);
    expect(ctx.source).toBe("bulk");
  });
});

describe("partitionSignals", () => {
  it("partitions signals into active and suppressed", () => {
    const store = emptyStore();
    store.ignoreFile.suppressions = [
      { ruleId: "DB003" },
    ];

    const s1 = makeSignal({ ruleId: "DB003" });
    const s2 = makeSignal({ id: "DB001-User-name", ruleId: "DB001" });

    const { active, suppressed } = partitionSignals([s1, s2], store);
    expect(active).toHaveLength(1);
    expect(active[0].ruleId).toBe("DB001");
    expect(suppressed).toHaveLength(1);
    expect(suppressed[0].signal.ruleId).toBe("DB003");
    expect(suppressed[0].context.suppressed).toBe(true);
  });
});

describe("generateBulkSuppressions", () => {
  it("generates bulk entries from signals", () => {
    const signals = [
      makeSignal({ ruleId: "DB003" }),
      makeSignal({ id: "DB001-User-name", ruleId: "DB001" }),
    ];

    const entries = generateBulkSuppressions(signals);
    expect(entries).toHaveLength(2);
    expect(entries.map((e) => e.ruleId).sort()).toEqual(["DB001", "DB003"]);
  });

  it("deduplicates same rule+entity", () => {
    const signals = [
      makeSignal({ id: "DB003-User-email", ruleId: "DB003" }),
      makeSignal({ id: "DB003-User-name", ruleId: "DB003" }),
    ];

    const entries = generateBulkSuppressions(signals);
    // Both have entityName "User" from evidence, so deduplicated
    expect(entries).toHaveLength(1);
    expect(entries[0].count).toBe(2);
  });
});

describe("findUnusedSuppressions", () => {
  it("finds entries that don't match any signals", () => {
    const store = emptyStore();
    store.ignoreFile.suppressions = [
      { ruleId: "DB003" },
      { ruleId: "API001" },
    ];

    const signals = [makeSignal({ ruleId: "DB003" })];
    const unused = findUnusedSuppressions(signals, store);
    expect(unused).toHaveLength(1);
    expect(unused[0].ruleId).toBe("API001");
  });

  it("ignores expired entries", () => {
    const store = emptyStore();
    store.ignoreFile.suppressions = [
      { ruleId: "API001", expires: "2020-01-01" },
    ];

    const signals: DriftSignal[] = [];
    const unused = findUnusedSuppressions(signals, store);
    expect(unused).toHaveLength(0);
  });
});
