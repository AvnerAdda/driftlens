import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadConfig, resolveConfig } from "../config.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

function configFixture(name: string): string {
  return join(__dirname, "fixtures", name);
}

describe("loadConfig", () => {
  it("returns null when no config file exists", async () => {
    const result = await loadConfig(configFixture("nonexistent-dir-12345"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toBeNull();
  });

  it("parses a valid config file", async () => {
    const result = await loadConfig(configFixture("valid-config"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).not.toBeNull();
    expect(result.data!.rules).toEqual({
      DB001: "error",
      DB003: "off",
    });
    expect(result.data!.files?.include).toEqual(["src/**"]);
  });

  it("returns parse_error for invalid JSON", async () => {
    const result = await loadConfig(configFixture("invalid-config"));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("parse_error");
  });

  it("strips JSONC comments correctly", async () => {
    const result = await loadConfig(configFixture("jsonc-config"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).not.toBeNull();
    expect(result.data!.rules).toEqual({
      DB001: "error",
      DB003: "off",
    });
  });
});

describe("resolveConfig", () => {
  it("returns defaults when config is null", () => {
    const resolved = resolveConfig(null);
    expect(resolved.rules).toEqual({});
    expect(resolved.files.include).toEqual([]);
    expect(resolved.files.ignore).toEqual([]);
  });

  it("merges config with defaults", () => {
    const resolved = resolveConfig({
      rules: { DB001: "error", DB003: "off" },
    });
    expect(resolved.rules).toEqual({ DB001: "error", DB003: "off" });
    expect(resolved.files.include).toEqual([]);
  });
});
