import { writeFile } from "node:fs/promises";
import { consola } from "consola";
import ora from "ora";
import type { LayerState, ExtractorError } from "@driftlens/types";
import { extractPrisma, extractOpenApi } from "@driftlens/mcp-server";
import { detectDrift } from "@driftlens/analysis";
import { autoDetectStacks } from "../auto-detect.js";
import { formatTextOutput } from "../formatters/text.js";
import { formatJsonOutput } from "../formatters/json.js";

export interface ScanOptions {
  format?: string;
  quiet?: boolean;
  verbose?: boolean;
  debug?: boolean;
  strict?: boolean;
  failFast?: boolean;
  jsonOutput?: string;
}

type ExtractFn = (filePath: string) => Promise<{ ok: true; data: LayerState } | { ok: false; error: ExtractorError }>;

const EXTRACTOR_MAP: Record<string, ExtractFn> = {
  prisma: extractPrisma,
  openapi: extractOpenApi,
};

const logger = consola.withTag("driftlens");

export async function scan(
  cwd: string,
  options: ScanOptions = {},
): Promise<number> {
  const isTTY = process.stderr.isTTY && !process.env.CI;
  const isQuiet = options.quiet ?? false;
  const outputFormat = options.format ?? "text";

  // Configure consola verbosity
  if (options.debug) {
    consola.level = 5;
  } else if (options.verbose) {
    consola.level = 4;
  } else if (isQuiet) {
    consola.level = 0;
  }

  // Step 1: Auto-detect stacks
  const spinner = isTTY && !isQuiet ? ora({ stream: process.stderr }) : null;

  spinner?.start("Detecting stacks...");
  const stacks = await autoDetectStacks(cwd);

  if (stacks.length === 0) {
    spinner?.fail("No supported stacks found");
    logger.error("No Prisma schemas or OpenAPI specs found in the current directory.");
    return 2;
  }

  const stackNames = stacks.map((s) => s.name).join(", ");
  spinner?.succeed(`Found ${stacks.length} stack${stacks.length !== 1 ? "s" : ""}: ${stackNames}`);

  // Step 2: Extract each stack
  const layers: LayerState[] = [];
  const errors: string[] = [];
  const skippedChecks: Array<{ check: string; reason: string }> = [];

  for (const stack of stacks) {
    const extractFn = EXTRACTOR_MAP[stack.name];
    if (!extractFn) {
      errors.push(`No extractor for stack: ${stack.name}`);
      if (options.failFast) return 2;
      continue;
    }

    spinner?.start(`Parsing ${stack.name}...`);
    const result = await extractFn(stack.filePath);

    if (result.ok) {
      const entityCount = result.data.entities.length;
      spinner?.succeed(
        `Parsed ${stack.name}: ${entityCount} entit${entityCount !== 1 ? "ies" : "y"}`,
      );
      layers.push(result.data);
    } else {
      spinner?.fail(`Failed to parse ${stack.name}: ${result.error.message}`);
      errors.push(`${stack.name}: ${result.error.message}`);
      if (options.failFast) return 2;
    }
  }

  // Track skipped checks (LLM analysis not available without auth)
  skippedChecks.push({
    check: "llm_semantic_analysis",
    reason: "No API key configured. Run 'driftlens auth login' for AI-powered analysis.",
  });

  if (layers.length === 0) {
    logger.error("No layers could be parsed.");
    return 2;
  }

  // Step 3: Detect drift
  const result = detectDrift(layers);
  if (!result.ok) {
    logger.error(`Analysis failed: ${result.error.message}`);
    return 2;
  }
  const signals = result.data;

  // Step 4: Output results
  if (outputFormat === "json") {
    process.stdout.write(formatJsonOutput(signals, errors, skippedChecks) + "\n");
  } else {
    if (signals.length === 0) {
      const totalEntities = layers.reduce(
        (sum, l) => sum + l.entities.length,
        0,
      );
      if (!isQuiet) {
        process.stdout.write(
          `\x1b[32m\u2713 No drift detected across ${layers.length} stack${layers.length !== 1 ? "s" : ""} (${totalEntities} entities)\x1b[0m\n`,
        );
      }
    } else {
      process.stdout.write(formatTextOutput(signals) + "\n");
    }
  }

  // Step 5: Write JSON output file if requested
  if (options.jsonOutput) {
    await writeFile(options.jsonOutput, formatJsonOutput(signals, errors, skippedChecks) + "\n");
  }

  // Step 6: Exit code
  if (signals.length > 0) return 1;
  if (options.strict && skippedChecks.length > 0) return 3;
  return 0;
}
