import { bench, describe } from "vitest";
import type { ExtractorError, LayerState } from "@driftlens/types";
import { extractDockerCompose, extractOpenApi, extractPrisma, extractTypeScript, extractDotenv, extractZod } from "@driftlens/mcp-server";
import { detectDrift } from "@driftlens/analysis";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { autoDetectStacks } from "../auto-detect.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const monorepoFixture = join(__dirname, "fixtures", "monorepo-project");

type ExtractFn = (filePath: string) => Promise<{ ok: true; data: LayerState } | { ok: false; error: ExtractorError }>;

const EXTRACTORS: Record<string, ExtractFn> = {
  prisma: extractPrisma,
  openapi: extractOpenApi,
  typescript: extractTypeScript,
  zod: extractZod,
  "docker-compose": extractDockerCompose,
  dotenv: extractDotenv,
};

async function runScanCore(cwd: string): Promise<void> {
  const stacks = await autoDetectStacks(cwd);
  const results = await Promise.all(
    stacks.map(async (stack) => {
      const extractor = EXTRACTORS[stack.name];
      if (!extractor) {
        throw new Error(`Missing extractor for ${stack.name}`);
      }
      return extractor(stack.filePath);
    }),
  );

  const layers = results.map((result) => {
    if (!result.ok) {
      throw new Error(result.error.message);
    }
    return result.data;
  });

  const drift = detectDrift(layers);
  if (!drift.ok) {
    throw new Error(drift.error.message);
  }
}

describe("scan core benchmarks", () => {
  bench("runs auto-detect + extract + detect (target: <2000ms local / <5000ms CI)", async () => {
    await runScanCore(monorepoFixture);
  });
});