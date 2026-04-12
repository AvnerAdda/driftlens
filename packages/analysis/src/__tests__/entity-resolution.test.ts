import { describe, expect, it } from "vitest";
import { normalizeEntityName, diceCoefficient } from "../entity-resolution.js";

describe("normalizeEntityName", () => {
  it("normalizes PascalCase to lowercase", () => {
    expect(normalizeEntityName("UserProfile")).toBe("user_profile");
  });

  it("normalizes camelCase to lowercase", () => {
    expect(normalizeEntityName("userProfile")).toBe("user_profile");
  });

  it("normalizes snake_case (already lowercase)", () => {
    expect(normalizeEntityName("user_profile")).toBe("user_profile");
  });

  it("normalizes kebab-case to snake_case", () => {
    expect(normalizeEntityName("user-profile")).toBe("user_profile");
  });

  it("handles single word", () => {
    expect(normalizeEntityName("User")).toBe("user");
  });

  it("handles multiple consecutive uppercase letters", () => {
    // The regex only splits on lowercase→uppercase transitions, so "API" stays together
    expect(normalizeEntityName("APIResponse")).toBe("apiresponse");
  });
});

describe("diceCoefficient", () => {
  it("returns 1.0 for identical strings", () => {
    expect(diceCoefficient("User", "User")).toBe(1.0);
  });

  it("returns 1.0 for case-insensitive identical strings", () => {
    expect(diceCoefficient("User", "user")).toBe(1.0);
  });

  it("returns 0.0 for completely different strings", () => {
    expect(diceCoefficient("abc", "xyz")).toBe(0.0);
  });

  it("returns 0.0 for single-character strings", () => {
    expect(diceCoefficient("a", "b")).toBe(0.0);
  });

  it("returns high score for similar strings", () => {
    const score = diceCoefficient("UserProfile", "UserProfiles");
    expect(score).toBeGreaterThan(0.8);
  });

  it("returns moderate score for partially similar strings", () => {
    const score = diceCoefficient("user_email", "user_name");
    expect(score).toBeGreaterThan(0.3);
    expect(score).toBeLessThan(0.8);
  });
});
