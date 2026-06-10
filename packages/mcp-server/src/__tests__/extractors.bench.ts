import { bench, describe } from "vitest";
import { extractOpenApi, extractPrisma, extractTypeScript, extractZod } from "../index.js";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));

function fixture(name: string): string {
  return join(__dirname, "fixtures", name);
}

describe("extractor benchmarks", () => {
  bench("extracts Prisma schema (target: <500ms local / <1000ms CI)", async () => {
    await extractPrisma(fixture("simple-blog.prisma"));
  });

  bench("extracts OpenAPI spec (target: <500ms local / <1000ms CI)", async () => {
    await extractOpenApi(fixture("simple-blog-openapi.yaml"));
  });

  bench("extracts TypeScript types (target: <500ms local / <1000ms CI)", async () => {
    await extractTypeScript(fixture("simple-blog-types.ts"));
  });

  bench("extracts Zod schemas (target: <750ms local / <1500ms CI)", async () => {
    await extractZod(fixture("simple-blog-zod.ts"));
  });
});