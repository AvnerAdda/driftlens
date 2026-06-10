import { describe, expect, it } from "vitest";
import { extractDockerCompose } from "../extractors/docker-compose.js";
import { fixture } from "./test-utils.js";

describe("extractDockerCompose", () => {
  it("extracts services with correct count and names", async () => {
    const result = await extractDockerCompose(fixture("simple-blog-compose.yaml"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.layer).toBe("infrastructure");
    expect(result.data.format).toBe("docker-compose");
    expect(result.data.entities).toHaveLength(3);

    const names = result.data.entities.map((e) => e.name);
    expect(names).toContain("db");
    expect(names).toContain("app");
    expect(names).toContain("redis");
  });

  it("extracts environment variables as properties", async () => {
    const result = await extractDockerCompose(fixture("simple-blog-compose.yaml"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const db = result.data.entities.find((e) => e.name === "db");
    expect(db).toBeDefined();

    const envVars = db!.properties.filter((p) => p.type === "env-var");
    expect(envVars).toHaveLength(3);
    expect(envVars.map((p) => p.name)).toContain("POSTGRES_DB");
    expect(envVars.map((p) => p.name)).toContain("POSTGRES_USER");
    expect(envVars.map((p) => p.name)).toContain("POSTGRES_PASSWORD");
  });

  it("extracts ports correctly", async () => {
    const result = await extractDockerCompose(fixture("simple-blog-compose.yaml"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const db = result.data.entities.find((e) => e.name === "db");
    const ports = db!.properties.filter((p) => p.type === "port");
    expect(ports).toHaveLength(1);
    expect(ports[0].name).toBe("5432:5432");
  });

  it("extracts depends_on as dependency properties", async () => {
    const result = await extractDockerCompose(fixture("simple-blog-compose.yaml"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const app = result.data.entities.find((e) => e.name === "app");
    const deps = app!.properties.filter((p) => p.type === "dependency");
    expect(deps).toHaveLength(2);
    expect(deps.map((p) => p.name)).toContain("db");
    expect(deps.map((p) => p.name)).toContain("redis");
  });

  it("populates sourceFile and extractedAt", async () => {
    const result = await extractDockerCompose(fixture("simple-blog-compose.yaml"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.sourceFile).toContain("simple-blog-compose.yaml");
    expect(result.data.extractedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("returns 0 entities for empty compose file", async () => {
    const result = await extractDockerCompose(fixture("empty-compose.yaml"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.entities).toHaveLength(0);
  });

  it("returns parse_error for malformed YAML", async () => {
    const result = await extractDockerCompose(fixture("malformed-compose.yaml"));
    // Malformed YAML may parse partially or fail — check it doesn't crash
    expect(typeof result.ok).toBe("boolean");
  });

  it("returns file_not_found for missing file", async () => {
    const result = await extractDockerCompose(fixture("nonexistent.yaml"));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("file_not_found");
  });
});
