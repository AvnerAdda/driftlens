import { beforeAll, bench, describe } from "vitest";
import type { LayerState } from "@driftlens/types";
import { extractOpenApi, extractPrisma } from "@driftlens/mcp-server";
import { buildEntityRegistry } from "../entity-registry.js";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));

function fixture(name: string): string {
  return join(__dirname, "..", "..", "..", "mcp-server", "src", "__tests__", "fixtures", name);
}

let dbLayer: LayerState;
let apiLayer: LayerState;

beforeAll(async () => {
  const prisma = await extractPrisma(fixture("simple-blog.prisma"));
  const openapi = await extractOpenApi(fixture("simple-blog-openapi.yaml"));

  if (!prisma.ok) {
    throw new Error(prisma.error.message);
  }
  if (!openapi.ok) {
    throw new Error(openapi.error.message);
  }

  dbLayer = prisma.data;
  apiLayer = openapi.data;
});

describe("entity registry benchmarks", () => {
  bench("builds DB to API registry (target: <100ms local / <250ms CI)", () => {
    buildEntityRegistry([dbLayer], [apiLayer]);
  });
});