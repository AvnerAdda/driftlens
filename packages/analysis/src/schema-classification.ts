import type { Entity } from "@driftlens/types";

/**
 * Schema classification for noise reduction.
 * Classifies OpenAPI schemas as DTO, entity, or utility
 * to prevent false-positive entity matching against DB models.
 */

/** DTO suffix patterns — schemas ending with these are transport-layer DTOs, not data models */
const DTO_SUFFIXES = [
  "Input", "Output", "Dto", "DTO",
  "Request", "Response",
  "Payload", "Body",
  "Args", "Params",
  "Filter", "Query",
  "Result", "Command",
  "Event", "Message",
];

/** CRUD prefixes that combined with a suffix indicate a DTO */
const CRUD_PREFIXES = [
  "Create", "Update", "Delete", "Patch", "Upsert",
  "Get", "Find", "List", "Search", "Fetch",
  "Bulk", "Batch",
];

/** Versioned schema pattern: Name_YYYY_MM_DD */
const VERSIONED_PATTERN = /_\d{4}_\d{2}_\d{2}$/;

/** Pagination wrapper field names */
const PAGINATION_FIELDS = new Set([
  "data", "items", "results", "records",
  "totalCount", "total", "count",
  "cursor", "nextCursor", "prevCursor",
  "hasMore", "hasNextPage", "hasPreviousPage",
  "page", "pageSize", "limit", "offset",
  "meta", "pagination",
]);

/** Path parameter pattern — schemas that are just ID references */
const PATH_PARAM_PATTERN = /^[a-z][a-zA-Z]*Id$/;

const EXTERNAL_PROVIDER_PREFIXES = [
  "Remote",
  "Github",
  "GitHub",
  "Gitlab",
  "GitLab",
  "Aws",
  "AWS",
  "Azure",
  "Provider",
];

export type SchemaClass = "dto" | "entity" | "pagination" | "path-param" | "utility";

/**
 * Classify an OpenAPI schema entity.
 * Returns the classification that determines how rules should treat it.
 */
export function classifySchema(entity: Entity): SchemaClass {
  const { name, properties } = entity;

  // 1. Path parameter schemas (e.g., "organizationId", "teamId")
  if (PATH_PARAM_PATTERN.test(name) && properties.length <= 2) {
    return "path-param";
  }

  // 2. Versioned schemas (e.g., "BookerLayouts_2024_06_14")
  if (VERSIONED_PATTERN.test(name)) {
    return "dto";
  }

  // 3. CRUD prefix + suffix combo (e.g., "CreateBookingInput", "GetAllAttributeOptionOutput")
  for (const prefix of CRUD_PREFIXES) {
    if (name.startsWith(prefix)) {
      for (const suffix of DTO_SUFFIXES) {
        if (name.endsWith(suffix)) {
          return "dto";
        }
      }
      // CRUD prefix alone with no model-like name is likely a DTO
      // e.g., "CreateEventType" without suffix — keep as potential entity
    }
  }

  // 4. Suffix-only match (e.g., "RefreshTokenInput", "UserOutput", "BookingResponse")
  for (const suffix of DTO_SUFFIXES) {
    if (name.endsWith(suffix) && name.length > suffix.length) {
      return "dto";
    }
  }

  // 5. Pagination wrapper detection
  if (properties.length > 0) {
    const paginationFieldCount = properties.filter((p) =>
      PAGINATION_FIELDS.has(p.name),
    ).length;
    if (paginationFieldCount >= 2 && paginationFieldCount / properties.length >= 0.5) {
      return "pagination";
    }
  }

  return "entity";
}

/**
 * Check if a schema should be excluded from entity matching against DB models.
 * DTOs, pagination wrappers, and path params should not match.
 */
export function shouldSkipEntityMatching(entity: Entity): boolean {
  const cls = classifySchema(entity);
  return cls !== "entity";
}

export function isExternalProviderEntity(entity: Entity): boolean {
  return EXTERNAL_PROVIDER_PREFIXES.some((prefix) => {
    if (!entity.name.startsWith(prefix)) return false;
    const next = entity.name.at(prefix.length);
    return next !== undefined && /[A-Z0-9]/.test(next);
  });
}

/**
 * Strip known DTO suffixes from a schema name to extract the core entity name.
 * e.g., "UserOutput" → "User", "CreateBookingInput" → "Booking"
 */
export function extractCoreEntityName(name: string): string {
  // Strip version suffix first
  let core = name.replace(VERSIONED_PATTERN, "");

  // Strip DTO suffixes
  for (const suffix of DTO_SUFFIXES) {
    if (core.endsWith(suffix) && core.length > suffix.length) {
      core = core.slice(0, -suffix.length);
      break;
    }
  }

  // Strip CRUD prefixes
  for (const prefix of CRUD_PREFIXES) {
    if (core.startsWith(prefix) && core.length > prefix.length) {
      // Ensure the next char is uppercase (not stripping "Getting" from "GettingStarted")
      const rest = core.slice(prefix.length);
      if (rest[0] === rest[0].toUpperCase()) {
        core = rest;
        break;
      }
    }
  }

  return core;
}

/** Security-sensitive field patterns — DB003 should not fire for these */
const SECURITY_PATTERNS = [
  /passw/i,
  /secret/i,
  /(?<!author)token/i,
  /credential/i,
  /private.?key/i,
  /api.?key/i,
  /crypt/i,
  /salt/i,
  /backup.?code/i,
  /two.?factor/i,
  /csrf|xsrf/i,
  /session.?id/i,
  /^hash$/i,
];

const SECURITY_EXACT = new Set([
  "password", "passwordHash", "passwordDigest",
  "twoFactorSecret", "twoFactorEnabled",
  "backupCodes",
  "secret", "signingSecret", "webhookSecret",
  "apiKey", "apiSecret",
  "privateKey", "publicKey", "encryptionKey",
  "resetToken", "verificationToken", "sessionToken",
  "refreshToken", "accessToken",
  "identityProviderAccountId",
  "ssn", "cvv",
]);

/**
 * Check if a field name matches security-sensitive patterns.
 * These fields are intentionally excluded from APIs and should not trigger DB003.
 */
export function isSecurityField(fieldName: string): boolean {
  if (SECURITY_EXACT.has(fieldName)) return true;
  return SECURITY_PATTERNS.some((p) => p.test(fieldName));
}

/** Infrastructure field pattern — common audit/bookkeeping fields */
const INFRA_PATTERN = /^(created|updated|modified|deleted)(At|By|On|Date)$/i;

/**
 * Check if a field name is an infrastructure/audit field.
 * These are commonly omitted from API responses, especially on join tables.
 */
export function isInfrastructureField(fieldName: string): boolean {
  return INFRA_PATTERN.test(fieldName);
}
