import { describe, expect, it } from "vitest";
import type { Entity } from "@driftlens/types";
import {
  classifySchema,
  shouldSkipEntityMatching,
  extractCoreEntityName,
  isExternalProviderEntity,
  isSecurityField,
  isInfrastructureField,
} from "../schema-classification.js";

function makeEntity(name: string, propertyNames: string[] = []): Entity {
  return {
    name,
    kind: "schema",
    properties: propertyNames.map((n) => ({
      name: n,
      type: "string",
      required: true,
      metadata: {},
    })),
  };
}

describe("classifySchema", () => {
  it("classifies CRUD+suffix schemas as DTO", () => {
    expect(classifySchema(makeEntity("CreateBookingInput"))).toBe("dto");
    expect(classifySchema(makeEntity("GetAllAttributeOptionOutput"))).toBe("dto");
    expect(classifySchema(makeEntity("UpdateScheduleDto"))).toBe("dto");
    expect(classifySchema(makeEntity("DeleteUserResponse"))).toBe("dto");
    expect(classifySchema(makeEntity("ListEventsResult"))).toBe("dto");
    expect(classifySchema(makeEntity("BatchCreateParams"))).toBe("dto");
  });

  it("classifies suffix-only schemas as DTO", () => {
    expect(classifySchema(makeEntity("RefreshTokenInput"))).toBe("dto");
    expect(classifySchema(makeEntity("UserOutput"))).toBe("dto");
    expect(classifySchema(makeEntity("BookingResponse"))).toBe("dto");
    expect(classifySchema(makeEntity("OAuth2ExchangeConfidentialInput"))).toBe("dto");
    expect(classifySchema(makeEntity("EventTypeWorkflowOutput"))).toBe("dto");
  });

  it("classifies versioned schemas as DTO", () => {
    expect(classifySchema(makeEntity("BookerLayouts_2024_06_14"))).toBe("dto");
    expect(classifySchema(makeEntity("EventType_2024_04_15"))).toBe("dto");
  });

  it("classifies path parameter schemas", () => {
    expect(classifySchema(makeEntity("organizationId", []))).toBe("path-param");
    expect(classifySchema(makeEntity("teamId", []))).toBe("path-param");
    expect(classifySchema(makeEntity("userId", ["value"]))).toBe("path-param");
  });

  it("classifies pagination wrappers", () => {
    const paginationEntity = makeEntity("UserListResponse", [
      "data", "totalCount", "hasMore", "cursor",
    ]);
    // Ends with "Response" — caught as DTO first
    expect(classifySchema(paginationEntity)).toBe("dto");

    const plainPagination = makeEntity("UserList", [
      "data", "totalCount", "hasMore", "cursor",
    ]);
    expect(classifySchema(plainPagination)).toBe("pagination");
  });

  it("classifies plain entity schemas as entity", () => {
    expect(classifySchema(makeEntity("User", ["id", "name", "email"]))).toBe("entity");
    expect(classifySchema(makeEntity("Booking", ["id", "startTime"]))).toBe("entity");
    expect(classifySchema(makeEntity("Survey", ["id", "title"]))).toBe("entity");
    expect(classifySchema(makeEntity("EventType", ["id", "slug"]))).toBe("entity");
  });
});

describe("shouldSkipEntityMatching", () => {
  it("skips DTOs", () => {
    expect(shouldSkipEntityMatching(makeEntity("CreateBookingInput"))).toBe(true);
  });

  it("skips path params", () => {
    expect(shouldSkipEntityMatching(makeEntity("teamId"))).toBe(true);
  });

  it("does not skip entities", () => {
    expect(shouldSkipEntityMatching(makeEntity("User", ["id"]))).toBe(false);
  });
});

describe("isExternalProviderEntity", () => {
  it("detects provider-prefixed transport entities", () => {
    expect(isExternalProviderEntity(makeEntity("RemoteGitRepository"))).toBe(true);
    expect(isExternalProviderEntity(makeEntity("GithubUser"))).toBe(true);
    expect(isExternalProviderEntity(makeEntity("GitLabProject"))).toBe(true);
    expect(isExternalProviderEntity(makeEntity("AwsRepository"))).toBe(true);
    expect(isExternalProviderEntity(makeEntity("AzureDevOpsRepository"))).toBe(true);
    expect(isExternalProviderEntity(makeEntity("ProviderRepository"))).toBe(true);
  });

  it("does not flag regular entity names", () => {
    expect(isExternalProviderEntity(makeEntity("GitRepository"))).toBe(false);
    expect(isExternalProviderEntity(makeEntity("User"))).toBe(false);
  });
});

describe("extractCoreEntityName", () => {
  it("strips DTO suffixes", () => {
    expect(extractCoreEntityName("UserOutput")).toBe("User");
    expect(extractCoreEntityName("BookingResponse")).toBe("Booking");
    expect(extractCoreEntityName("EventTypeInput")).toBe("EventType");
  });

  it("strips CRUD prefixes", () => {
    expect(extractCoreEntityName("CreateBooking")).toBe("Booking");
    expect(extractCoreEntityName("GetUser")).toBe("User");
    expect(extractCoreEntityName("ListEvents")).toBe("Events");
  });

  it("strips both prefix and suffix", () => {
    expect(extractCoreEntityName("CreateBookingInput")).toBe("Booking");
    expect(extractCoreEntityName("GetAllAttributeOptionOutput")).toBe("AllAttributeOption");
  });

  it("strips version suffixes", () => {
    expect(extractCoreEntityName("BookerLayouts_2024_06_14")).toBe("BookerLayouts");
  });

  it("preserves plain entity names", () => {
    expect(extractCoreEntityName("User")).toBe("User");
    expect(extractCoreEntityName("Booking")).toBe("Booking");
  });
});

describe("isSecurityField", () => {
  it("detects security fields by exact match", () => {
    expect(isSecurityField("password")).toBe(true);
    expect(isSecurityField("passwordHash")).toBe(true);
    expect(isSecurityField("twoFactorSecret")).toBe(true);
    expect(isSecurityField("backupCodes")).toBe(true);
    expect(isSecurityField("apiKey")).toBe(true);
    expect(isSecurityField("privateKey")).toBe(true);
    expect(isSecurityField("sessionToken")).toBe(true);
  });

  it("detects security fields by pattern", () => {
    expect(isSecurityField("userPassword")).toBe(true);
    expect(isSecurityField("encryptedData")).toBe(true);
    expect(isSecurityField("passwordDigest")).toBe(true);
    expect(isSecurityField("csrfToken")).toBe(true);
  });

  it("does not flag non-security fields", () => {
    expect(isSecurityField("name")).toBe(false);
    expect(isSecurityField("email")).toBe(false);
    expect(isSecurityField("authorId")).toBe(false);
    expect(isSecurityField("title")).toBe(false);
  });
});

describe("isInfrastructureField", () => {
  it("detects timestamp fields", () => {
    expect(isInfrastructureField("createdAt")).toBe(true);
    expect(isInfrastructureField("updatedAt")).toBe(true);
    expect(isInfrastructureField("deletedAt")).toBe(true);
    expect(isInfrastructureField("modifiedAt")).toBe(true);
    expect(isInfrastructureField("createdBy")).toBe(true);
    expect(isInfrastructureField("updatedBy")).toBe(true);
  });

  it("does not flag regular fields", () => {
    expect(isInfrastructureField("name")).toBe(false);
    expect(isInfrastructureField("id")).toBe(false);
    expect(isInfrastructureField("status")).toBe(false);
  });
});
