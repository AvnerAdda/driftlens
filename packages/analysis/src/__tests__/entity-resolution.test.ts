import { describe, expect, it } from "vitest";
import { normalizeEntityName } from "../entity-resolution.js";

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
