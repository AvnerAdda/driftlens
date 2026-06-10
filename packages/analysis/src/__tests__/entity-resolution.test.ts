import { describe, expect, it } from "vitest";
import type { Entity, LayerState } from "@driftlens/types";
import { normalizeEntityName, diceCoefficient, findMatchingEntity } from "../entity-resolution.js";

function makeEntity(name: string, kind: string, propertyNames: string[]): Entity {
  return {
    name,
    kind,
    properties: propertyNames.map((propertyName) => ({
      name: propertyName,
      type: "string",
      required: true,
      metadata: {},
    })),
  };
}

function makeFrontendState(entities: Entity[]): LayerState {
  return {
    layer: "frontend",
    format: "typescript",
    sourceFile: "types.ts",
    extractedAt: new Date().toISOString(),
    entities,
    metadata: {},
  };
}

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

describe("findMatchingEntity", () => {
  it("does not fuzzy-match DB models to external provider DTOs", () => {
    const dbEntity = makeEntity("GitRepository", "table", [
      "id",
      "name",
      "groupName",
      "baseBranchName",
      "gitOrganizationId",
      "createdAt",
      "updatedAt",
    ]);
    const frontend = makeFrontendState([
      makeEntity("RemoteGitRepository", "interface", [
        "name",
        "url",
        "private",
        "fullName",
        "defaultBranch",
        "groupName",
      ]),
    ]);

    expect(findMatchingEntity("GitRepository", frontend, dbEntity)).toBeUndefined();
  });

  it("still accepts exact matches for provider-prefixed model names", () => {
    const dbEntity = makeEntity("GithubRepository", "table", ["id", "name"]);
    const frontend = makeFrontendState([
      makeEntity("GithubRepository", "interface", ["id", "name"]),
    ]);

    expect(findMatchingEntity("GithubRepository", frontend, dbEntity)?.name).toBe("GithubRepository");
  });
});
