import type { LayerState, ExtractorError } from "@driftlens/types";
import { extractPrisma, extractOpenApi } from "@driftlens/mcp-server";
import { detectDrift } from "@driftlens/analysis";
import { autoDetectStacks } from "../auto-detect.js";
import { formatTextOutput } from "../formatters/text.js";
import { formatJsonOutput } from "../formatters/json.js";
import ora from "ora";

export interface ScanOptions {
  format?: string;
  quiet?: boolean;
  verbose?: boolean;
  debug?: boolean;
  strict?: boolean;
  jsonOutput?: string;
}

type ExtractFn = (filePath: string) => Promise<{ ok: true; data: LayerState } | { ok: false; error: ExtractorError }>;

const EXTRACTOR_MAP: Record<string, ExtractFn> = {
  prisma: extractPrisma,
  openapi: extractOpenApi,
};

export async function scan(
  cwd: string,
  options: ScanOptions = {},
): Promise<number> {
  const isTTY = process.stderr.isTTY && !process.env.CI;
  const isQuiet = options.quiet ?? false;
  const outputFormat = options.format ?? "text";

  // Step 1: Auto-detect stacks
  const spinner = isTTY && !isQuiet ? ora({ stream: process.stderr }) : null;

  spinner?.start("Detecting stacks...");
  const stacks = await autoDetectStacks(cwd);

  if (stacks.length === 0) {
    spinner?.fail("No supported stacks found");
    if (!isQuiet) {
      process.stderr.write(
        "No Prisma schemas or OpenAPI specs found in the current directory.\n",
      );
    }
    return 2;
  }

  const stackNames = stacks.map((s) => s.name).join(", ");
  spinner?.succeed(`Found ${stacks.length} stack${stacks.length !== 1 ? "s" : ""}: ${stackNames}`);

  // Step 2: Extract each stack
  const layers: LayerState[] = [];
  const errors: string[] = [];

  for (const stack of stacks) {
    const extractFn = EXTRACTOR_MAP[stack.name];
    if (!extractFn) {
      errors.push(`No extractor for stack: ${stack.name}`);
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
    }
  }

  if (layers.length === 0) {
    if (!isQuiet) {
      process.stderr.write("No layers could be parsed.\n");
    }
    return 2;
  }

  // Step 3: Detect drift
  const signals = detectDrift(layers);

  // Step 4: Output results
  if (outputFormat === "json") {
    process.stdout.write(formatJsonOutput(signals, errors) + "\n");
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
    const { writeFile } = await import("node:fs/promises");
    await writeFile(options.jsonOutput, formatJsonOutput(signals, errors) + "\n");
  }

  // Step 6: Exit code
  if (signals.length > 0) return 1;
  if (options.strict && errors.length > 0) return 3;
  return 0;
}
