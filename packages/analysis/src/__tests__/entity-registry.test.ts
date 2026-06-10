import { describe, expect, it } from "vitest";
import type { Entity, LayerState } from "@driftlens/types";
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

function makeApiLayer(schemas: Array<{ name: string; kind?: string; props?: string[] }>): LayerState {
  return {
    layer: "api",
    format: "openapi",
    sourceFile: "openapi.yaml",
    extractedAt: new Date().toISOString(),
    entities: schemas.map((s) => ({
      name: s.name,
      kind: (s.kind ?? "schema") as string,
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

describe("buildEntityRegistry", () => {
  describe("Tier 1 — Exact name match", () => {
    it("matches DB model to API schema with same name", () => {
      const db = makeDbLayer([{ name: "User" }]);
      const api = makeApiLayer([{ name: "User" }]);
      const registry = buildEntityRegistry([db], [api]);

      expect(registry.getApiMatch("User")).toBeDefined();
      expect(registry.getApiMatch("User")!.name).toBe("User");
      expect(registry.unmatchedDbModels).toHaveLength(0);
    });

    it("matches case-insensitively", () => {
      const db = makeDbLayer([{ name: "User" }]);
      const api = makeApiLayer([{ name: "user" }]);
      const registry = buildEntityRegistry([db], [api]);

      expect(registry.getApiMatch("User")).toBeDefined();
      expect(registry.getApiMatch("User")!.name).toBe("user");
    });

    it("matches multiple models", () => {
      const db = makeDbLayer([{ name: "User" }, { name: "Post" }]);
      const api = makeApiLayer([{ name: "User" }, { name: "Post" }]);
      const registry = buildEntityRegistry([db], [api]);

      expect(registry.getApiMatch("User")).toBeDefined();
      expect(registry.getApiMatch("Post")).toBeDefined();
      expect(registry.unmatchedDbModels).toHaveLength(0);
    });
  });

  describe("Tier 2 — Affix pattern matching", () => {
    it("matches DB model to API schema with Response suffix", () => {
      const db = makeDbLayer([{ name: "User", props: ["id", "email", "name"] }]);
      const api = makeApiLayer([{ name: "UserResponse", props: ["id", "email", "name"] }]);
      const registry = buildEntityRegistry([db], [api]);

      expect(registry.getApiMatch("User")).toBeDefined();
      expect(registry.getApiMatch("User")!.name).toBe("UserResponse");
    });

    it("matches DB model to API schema with Schema suffix", () => {
      const db = makeDbLayer([{ name: "Post", props: ["id", "title"] }]);
      const api = makeApiLayer([{ name: "PostSchema", props: ["id", "title"] }]);
      const registry = buildEntityRegistry([db], [api]);

      expect(registry.getApiMatch("Post")).toBeDefined();
      expect(registry.getApiMatch("Post")!.name).toBe("PostSchema");
    });

    it("matches DB model to API schema with WithX pattern", () => {
      const db = makeDbLayer([{ name: "User", props: ["id", "email", "name"] }]);
      const api = makeApiLayer([{ name: "UserWithPosts", props: ["id", "email", "name", "posts"] }]);
      const registry = buildEntityRegistry([db], [api]);

      expect(registry.getApiMatch("User")).toBeDefined();
      expect(registry.getApiMatch("User")!.name).toBe("UserWithPosts");
    });

    it("matches via extractCoreEntityName for DTO-classified schemas", () => {
      const db = makeDbLayer([{ name: "User", props: ["id", "email"] }]);
      const api = makeApiLayer([{ name: "UserOutput", props: ["id", "email"] }]);
      const registry = buildEntityRegistry([db], [api]);

      expect(registry.getApiMatch("User")).toBeDefined();
      expect(registry.getApiMatch("User")!.name).toBe("UserOutput");
    });

    it("does not match read-side DTOs that only share the core name", () => {
      const db = makeDbLayer([{
        name: "Session",
        props: ["id", "sessionToken", "userId", "expires"],
      }]);
      const api = makeApiLayer([{
        name: "SessionResponseDto",
        props: ["sessionId", "liveViewUrl"],
      }]);
      const registry = buildEntityRegistry([db], [api]);

      expect(registry.getApiMatch("Session")).toBeUndefined();
      expect(registry.getDbMatch("SessionResponseDto")).toBeUndefined();
      expect(registry.unmatchedDbModels).toHaveLength(1);
      expect(registry.unmatchedDbModels[0].name).toBe("Session");
    });
  });

  describe("Tier 3 — Pluralization/case", () => {
    it("matches DB model to pluralized API schema", () => {
      const db = makeDbLayer([{ name: "User", props: ["id", "name"] }]);
      const api = makeApiLayer([{ name: "users", props: ["id", "name"] }]);
      const registry = buildEntityRegistry([db], [api]);

      expect(registry.getApiMatch("User")).toBeDefined();
      expect(registry.getApiMatch("User")!.name).toBe("users");
    });

    it("handles y→ies pluralization", () => {
      const db = makeDbLayer([{ name: "Category", props: ["id", "name"] }]);
      const api = makeApiLayer([{ name: "categories", props: ["id", "name"] }]);
      const registry = buildEntityRegistry([db], [api]);

      expect(registry.getApiMatch("Category")).toBeDefined();
    });
  });

  describe("Tier 4 — Field overlap fallback", () => {
    it("matches via field overlap when names don't match", () => {
      const db = makeDbLayer([{
        name: "User",
        props: ["id", "email", "firstName", "lastName", "avatar"],
      }]);
      const api = makeApiLayer([{
        name: "Account",
        props: ["id", "email", "firstName", "lastName", "avatar", "displayName"],
      }]);
      const registry = buildEntityRegistry([db], [api]);

      expect(registry.getApiMatch("User")).toBeDefined();
      expect(registry.getApiMatch("User")!.name).toBe("Account");
    });

    it("does not match when field overlap is below threshold", () => {
      const db = makeDbLayer([{
        name: "User",
        props: ["id", "email", "name"],
      }]);
      const api = makeApiLayer([{
        name: "Payment",
        props: ["id", "amount", "currency", "status"],
      }]);
      const registry = buildEntityRegistry([db], [api]);

      expect(registry.getApiMatch("User")).toBeUndefined();
      expect(registry.unmatchedDbModels).toHaveLength(1);
      expect(registry.unmatchedDbModels[0].name).toBe("User");
    });
  });

  describe("Reverse lookups", () => {
    it("provides reverse API→DB lookup", () => {
      const db = makeDbLayer([{ name: "User" }]);
      const api = makeApiLayer([{ name: "User" }]);
      const registry = buildEntityRegistry([db], [api]);

      expect(registry.getDbMatch("User")).toBeDefined();
      expect(registry.getDbMatch("User")!.name).toBe("User");
    });

    it("reverse lookup works for affix matches", () => {
      const db = makeDbLayer([{ name: "Post", props: ["id", "title"] }]);
      const api = makeApiLayer([{ name: "PostResponse", props: ["id", "title"] }]);
      const registry = buildEntityRegistry([db], [api]);

      expect(registry.getDbMatch("PostResponse")).toBeDefined();
      expect(registry.getDbMatch("PostResponse")!.name).toBe("Post");
    });

    it("returns undefined for unmatched API schemas", () => {
      const db = makeDbLayer([{ name: "User" }]);
      const api = makeApiLayer([
        { name: "User" },
        { name: "CreateUserInput", props: ["email", "name"] },
      ]);
      const registry = buildEntityRegistry([db], [api]);

      expect(registry.getDbMatch("CreateUserInput")).toBeUndefined();
    });
  });

  describe("Unmatched DB models", () => {
    it("reports DB models with no API match", () => {
      const db = makeDbLayer([{ name: "User" }, { name: "AuditLog" }]);
      const api = makeApiLayer([{ name: "User" }]);
      const registry = buildEntityRegistry([db], [api]);

      expect(registry.unmatchedDbModels).toHaveLength(1);
      expect(registry.unmatchedDbModels[0].name).toBe("AuditLog");
    });

    it("returns empty when all models match", () => {
      const db = makeDbLayer([{ name: "User" }, { name: "Post" }]);
      const api = makeApiLayer([{ name: "User" }, { name: "Post" }]);
      const registry = buildEntityRegistry([db], [api]);

      expect(registry.unmatchedDbModels).toHaveLength(0);
    });
  });

  describe("Edge cases", () => {
    it("handles empty DB layers", () => {
      const api = makeApiLayer([{ name: "User" }]);
      const registry = buildEntityRegistry([], [api]);

      expect(registry.getApiMatch("User")).toBeUndefined();
      expect(registry.unmatchedDbModels).toHaveLength(0);
    });

    it("handles empty API layers", () => {
      const db = makeDbLayer([{ name: "User" }]);
      const registry = buildEntityRegistry([db], []);

      expect(registry.getApiMatch("User")).toBeUndefined();
      expect(registry.unmatchedDbModels).toHaveLength(1);
    });

    it("skips API endpoint entities (only matches schemas)", () => {
      const db = makeDbLayer([{ name: "User" }]);
      const api = makeApiLayer([
        { name: "User", kind: "endpoint", props: ["id"] },
        { name: "User", kind: "schema", props: ["id", "name"] },
      ]);
      const registry = buildEntityRegistry([db], [api]);

      const match = registry.getApiMatch("User");
      expect(match).toBeDefined();
      expect(match!.kind).toBe("schema");
    });

    it("does not match a DB table to an API enum schema", () => {
      const db = makeDbLayer([
        { name: "Action", props: ["id", "ruleId", "type", "subject", "content"] },
      ]);
      const api = makeApiLayer([
        { name: "ActionType", kind: "enum", props: ["LABEL", "ARCHIVE", "MARK_READ"] },
      ]);
      const registry = buildEntityRegistry([db], [api]);

      expect(registry.getApiMatch("Action")).toBeUndefined();
      expect(registry.getDbMatch("ActionType")).toBeUndefined();
      expect(registry.unmatchedDbModels).toHaveLength(1);
      expect(registry.unmatchedDbModels[0].name).toBe("Action");
    });

    it("does not match request-only OpenAPI schemas to DB models", () => {
      const db = makeDbLayer([{ name: "User", props: ["id", "email", "name"] }]);
      const api = makeApiLayer([{ name: "User", props: ["email", "name"] }]);
      api.entities[0].metadata = {
        openapiUsage: ["request"],
        requestSchema: true,
        responseSchema: false,
      };

      const registry = buildEntityRegistry([db], [api]);

      expect(registry.getApiMatch("User")).toBeUndefined();
      expect(registry.unmatchedDbModels.map((model) => model.name)).toEqual(["User"]);
    });

    it("prefers response schemas over request schemas for DB matching", () => {
      const db = makeDbLayer([{ name: "User", props: ["id", "email", "name"] }]);
      const api = makeApiLayer([
        { name: "User", props: ["email", "name"] },
        { name: "UserResponse", props: ["id", "email", "name"] },
      ]);
      api.entities[0].metadata = {
        openapiUsage: ["request"],
        requestSchema: true,
        responseSchema: false,
      };
      api.entities[1].metadata = {
        openapiUsage: ["response"],
        requestSchema: false,
        responseSchema: true,
      };

      const registry = buildEntityRegistry([db], [api]);

      expect(registry.getApiMatch("User")?.name).toBe("UserResponse");
    });

    it("does not double-claim API entities", () => {
      const db = makeDbLayer([
        { name: "User", props: ["id", "email", "name"] },
        { name: "UserProfile", props: ["id", "bio", "avatar"] },
      ]);
      const api = makeApiLayer([
        { name: "User", props: ["id", "email", "name"] },
        { name: "UserProfile", props: ["id", "bio", "avatar"] },
      ]);
      const registry = buildEntityRegistry([db], [api]);

      expect(registry.getApiMatch("User")!.name).toBe("User");
      expect(registry.getApiMatch("UserProfile")!.name).toBe("UserProfile");
    });

    it("prefers exact match over affix match", () => {
      const db = makeDbLayer([{ name: "User", props: ["id", "email"] }]);
      const api = makeApiLayer([
        { name: "User", props: ["id", "email"] },
        { name: "UserResponse", props: ["id", "email", "displayName"] },
      ]);
      const registry = buildEntityRegistry([db], [api]);

      expect(registry.getApiMatch("User")!.name).toBe("User");
    });

    it("matches ResponseDto suffix via Dto stripping (NestJS convention)", () => {
      const db = makeDbLayer([{ name: "User", props: ["id", "email", "name"] }]);
      const api = makeApiLayer([{ name: "UserResponseDto", props: ["id", "email", "name"] }]);
      const registry = buildEntityRegistry([db], [api]);

      expect(registry.getApiMatch("User")).toBeDefined();
      expect(registry.getApiMatch("User")!.name).toBe("UserResponseDto");
    });

    it("does not match write-side Dto names", () => {
      const db = makeDbLayer([{ name: "User", props: ["id", "email", "name"] }]);
      const api = makeApiLayer([{ name: "CreateUserDto", props: ["email", "name", "password"] }]);
      const registry = buildEntityRegistry([db], [api]);

      expect(registry.getApiMatch("User")).toBeUndefined();
    });

    it("Tier 4 rejects matches based only on ubiquitous fields", () => {
      const db = makeDbLayer([{
        name: "LabelEmbedding",
        props: ["id", "createdAt", "updatedAt", "name", "workspaceId", "metadata"],
      }]);
      const api = makeApiLayer([{
        name: "Label",
        props: ["id", "createdAt", "updatedAt", "name", "workspaceId", "color"],
      }]);
      const registry = buildEntityRegistry([db], [api]);

      // Without ubiquitous field filtering this would match via Tier 4.
      // With filtering, shared non-ubiquitous fields are only: name, workspaceId (2 < 4 threshold).
      expect(registry.getApiMatch("LabelEmbedding")).toBeUndefined();
    });
  });
});
