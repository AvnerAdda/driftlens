import { describe, expect, it } from "vitest";
import type { LayerState } from "@driftlens/types";
import { detectDrift } from "../detect.js";

function databaseLayer(entities: LayerState["entities"]): LayerState {
  return {
    layer: "database",
    format: "prisma",
    sourceFile: "schema.prisma",
    extractedAt: new Date().toISOString(),
    entities,
    metadata: {},
  };
}

function apiLayer(entities: LayerState["entities"]): LayerState {
  return {
    layer: "api",
    format: "openapi",
    sourceFile: "openapi.yaml",
    extractedAt: new Date().toISOString(),
    entities,
    metadata: {},
  };
}

function dbField(name: string, required: boolean, type = "string") {
  return {
    name,
    type,
    required,
    metadata: { isRelation: false, originalType: type },
  };
}

function apiField(name: string, required: boolean, type = "string") {
  return {
    name,
    type,
    required,
    metadata: { responseSchema: true },
  };
}

describe("evaluation replay regressions", () => {
  it("keeps RedPlanetHQ/core high-signal findings detectable", () => {
    const db = databaseLayer([
      {
        name: "User",
        kind: "table",
        properties: [dbField("id", true, "integer"), dbField("email", true), dbField("avatarUrl", false)],
      },
      {
        name: "Conversation",
        kind: "table",
        properties: [dbField("id", true, "integer"), dbField("createdAt", true), dbField("updatedAt", true)],
      },
      {
        name: "IngestionRule",
        kind: "table",
        properties: [dbField("id", true, "integer"), dbField("createdAt", true), dbField("updatedAt", true), dbField("text", true), dbField("source", true), dbField("isActive", true, "boolean")],
      },
      {
        name: "Label",
        kind: "table",
        properties: [dbField("id", true, "integer"), dbField("name", true), dbField("color", true), dbField("workspaceId", true), dbField("createdAt", true), dbField("updatedAt", true)],
      },
    ]);
    const api = apiLayer([
      {
        name: "UserInfo",
        kind: "schema",
        properties: [apiField("id", true, "integer"), apiField("email", true), apiField("picture", false)],
        metadata: { openapiUsage: ["response"], responseSchema: true, requestSchema: false },
      },
      {
        name: "Conversation",
        kind: "schema",
        properties: [apiField("id", false, "integer"), apiField("createdAt", false), apiField("updatedAt", false)],
        metadata: { openapiUsage: ["response"], responseSchema: true, requestSchema: false },
      },
      {
        name: "IngestionRule",
        kind: "schema",
        properties: [apiField("id", false, "integer"), apiField("createdAt", false), apiField("updatedAt", false), apiField("text", false), apiField("source", false), apiField("isActive", false, "boolean")],
        metadata: { openapiUsage: ["response"], responseSchema: true, requestSchema: false },
      },
      {
        name: "Label",
        kind: "schema",
        properties: [apiField("id", false, "integer"), apiField("name", false), apiField("color", false), apiField("workspaceId", false), apiField("createdAt", false), apiField("updatedAt", false)],
        metadata: { openapiUsage: ["response"], responseSchema: true, requestSchema: false },
      },
    ]);

    const result = detectDrift([db, api]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.some((signal) => signal.ruleId === "DB004" && signal.id === "DB004-UserInfo-picture")).toBe(true);
    expect(result.data.filter((signal) => signal.ruleId === "DB002" && signal.id.startsWith("DB002-Conversation-"))).toHaveLength(3);
    expect(result.data.filter((signal) => signal.ruleId === "DB002" && signal.id.startsWith("DB002-IngestionRule-"))).toHaveLength(6);
    expect(result.data.filter((signal) => signal.ruleId === "DB002" && signal.id.startsWith("DB002-Label-"))).toHaveLength(6);
  });

  it("keeps Formbricks and Cal.com strict likely-bug findings detectable", () => {
    const db = databaseLayer([
      {
        name: "Survey",
        kind: "table",
        properties: [dbField("id", true), dbField("name", true), dbField("type", true)],
      },
      {
        name: "Contact",
        kind: "table",
        properties: [dbField("id", true), dbField("email", false)],
      },
      {
        name: "Response",
        kind: "table",
        properties: [dbField("id", true), dbField("contactId", false), dbField("endingId", false), dbField("contactAttributes", false, "object"), dbField("displayId", false)],
      },
      {
        name: "CalVideoSettings",
        kind: "table",
        properties: [
          dbField("id", true),
          dbField("disableRecordingForGuests", true, "boolean"),
          dbField("disableRecordingForOrganizer", true, "boolean"),
          dbField("disableTranscriptionForGuests", true, "boolean"),
          dbField("disableTranscriptionForOrganizer", true, "boolean"),
          dbField("enableAutomaticRecordingForOrganizer", true, "boolean"),
          dbField("enableAutomaticTranscription", true, "boolean"),
        ],
      },
    ]);
    const api = apiLayer([
      {
        name: "Survey",
        kind: "schema",
        properties: [apiField("id", true), apiField("name", true), apiField("type", true), apiField("thankYouMessage", false), apiField("showThankYouMessage", false, "boolean"), apiField("displayProgressBar", false, "boolean")],
        metadata: { openapiUsage: ["response"], responseSchema: true, requestSchema: false },
      },
      {
        name: "Contact",
        kind: "schema",
        properties: [apiField("id", true), apiField("email", false), apiField("userId", true)],
        metadata: { openapiUsage: ["response"], responseSchema: true, requestSchema: false },
      },
      {
        name: "Response",
        kind: "schema",
        properties: [apiField("id", true), apiField("contactId", true), apiField("endingId", true), apiField("contactAttributes", true, "object"), apiField("displayId", true)],
        metadata: { openapiUsage: ["response"], responseSchema: true, requestSchema: false },
      },
      {
        name: "CalVideoSettings",
        kind: "schema",
        properties: [
          apiField("id", true),
          apiField("disableRecordingForGuests", false, "boolean"),
          apiField("disableRecordingForOrganizer", false, "boolean"),
          apiField("disableTranscriptionForGuests", false, "boolean"),
          apiField("disableTranscriptionForOrganizer", false, "boolean"),
          apiField("enableAutomaticRecordingForOrganizer", false, "boolean"),
          apiField("enableAutomaticTranscription", false, "boolean"),
        ],
        metadata: { openapiUsage: ["response"], responseSchema: true, requestSchema: false },
      },
    ]);

    const result = detectDrift([db, api]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.filter((signal) => signal.ruleId === "DB004" && signal.id.startsWith("DB004-Survey-"))).toHaveLength(3);
    expect(result.data.some((signal) => signal.ruleId === "DB004" && signal.id === "DB004-Contact-userId")).toBe(true);
    expect(result.data.filter((signal) => signal.ruleId === "DB002" && signal.id.startsWith("DB002-Response-"))).toHaveLength(4);
    expect(result.data.filter((signal) => signal.ruleId === "DB002" && signal.id.startsWith("DB002-CalVideoSettings-"))).toHaveLength(6);
  });
});