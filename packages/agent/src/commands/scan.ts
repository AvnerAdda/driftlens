import { writeFile } from "node:fs/promises";
import { relative } from "node:path";
import { consola } from "consola";
import ora from "ora";
import type { LayerState, ExtractorError, DriftSignal, SuppressionContext } from "@driftlens/types";
import { extractPrisma, extractOpenApi, extractTypeScript, extractDockerCompose, extractDotenv, extractZod } from "@driftlens/mcp-server";
import {
  detectDrift,
  loadDriftlensIgnore,
  loadBulkSuppressions,
  partitionSignals,
  generateBulkSuppressions,
  findUnusedSuppressions,
  type SuppressionStore,
} from "@driftlens/analysis";
import { autoDetectStacks } from "../auto-detect.js";
import { loadConfig, resolveConfig } from "../config.js";
import { scanInlineSuppressions } from "../inline-suppressions.js";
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
  top?: number;
  suppressAll?: boolean;
  pruneSuppressions?: boolean;
}

type ExtractFn = (filePath: string) => Promise<{ ok: true; data: LayerState } | { ok: false; error: ExtractorError }>;

const EXTRACTOR_MAP: Record<string, ExtractFn> = {
  prisma: extractPrisma,
  openapi: extractOpenApi,
  typescript: extractTypeScript,
  zod: extractZod,
  "docker-compose": extractDockerCompose,
  dotenv: extractDotenv,
};

const logger = consola.withTag("driftlens");

/**
 * Collapse repeated missing-dependency import errors into one actionable line
 * for terminal display. The full list stays in JSON output and skippedChecks.
 */
function summarizeErrorsForDisplay(errors: string[]): string[] {
  const DEP_MARKER = "project dependencies not installed";
  const depErrors = errors.filter((e) => e.includes(DEP_MARKER));
  if (depErrors.length <= 1) return errors;
  const rest = errors.filter((e) => !e.includes(DEP_MARKER));
  return [
    ...rest,
    `${depErrors.length} schema file(s) could not be imported because project dependencies are not installed — run your package manager's install (and 'prisma generate' if the project uses Prisma), then re-scan`,
  ];
}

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

  // Step 0: Load config (needed before stack detection for include/ignore patterns)
  const configResult = await loadConfig(cwd);
  if (!configResult.ok) {
    logger.warn(`Config error: ${configResult.error.message}`);
  }
  const resolvedConfig = resolveConfig(configResult.ok ? configResult.data : null);

  // Step 1: Auto-detect stacks
  const spinner = isTTY && !isQuiet ? ora({ stream: process.stderr }) : null;

  spinner?.start("Detecting stacks...");
  const stacks = await autoDetectStacks(cwd, {
    include: resolvedConfig.files.include.length > 0 ? resolvedConfig.files.include : undefined,
    ignore: resolvedConfig.files.ignore.length > 0 ? resolvedConfig.files.ignore : undefined,
  });

  if (stacks.length === 0) {
    spinner?.fail("No supported stacks found");
    logger.error("No Prisma schemas or OpenAPI specs found in the current directory.");
    return 2;
  }

  // Deduplicate stacks by file path (glob discovery can produce dupes)
  const seenPaths = new Set<string>();
  const uniqueStacks = stacks.filter((s) => {
    if (seenPaths.has(s.filePath)) return false;
    seenPaths.add(s.filePath);
    return true;
  });

  const stackNames = [...new Set(uniqueStacks.map((s) => s.name))].join(", ");
  spinner?.succeed(`Found ${uniqueStacks.length} stack${uniqueStacks.length !== 1 ? "s" : ""}: ${stackNames}`);

  // Build display labels for disambiguation (when multiple files share a stack name)
  const stackNameCounts = new Map<string, number>();
  for (const s of uniqueStacks) {
    stackNameCounts.set(s.name, (stackNameCounts.get(s.name) ?? 0) + 1);
  }
  function displayLabel(stack: { name: string; filePath: string }): string {
    if ((stackNameCounts.get(stack.name) ?? 0) > 1) {
      return `${stack.name} (${relative(cwd, stack.filePath)})`;
    }
    return stack.name;
  }

  // Step 2: Extract each stack
  const layers: LayerState[] = [];
  const errors: string[] = [];
  const skippedChecks: Array<{ check: string; reason: string }> = [];

  const missingExtractors = uniqueStacks.filter((stack) => !EXTRACTOR_MAP[stack.name]);
  for (const stack of missingExtractors) {
    errors.push(`No extractor for stack: ${stack.name}`);
  }
  if (missingExtractors.length > 0 && options.failFast) return 2;

  const extractableStacks = uniqueStacks.filter((stack) => Boolean(EXTRACTOR_MAP[stack.name]));
  if (extractableStacks.length > 0) {
    spinner?.start(
      `Parsing ${extractableStacks.length} stack${extractableStacks.length !== 1 ? "s" : ""}...`,
    );

    const extractionResults = await Promise.all(
      extractableStacks.map(async (stack) => {
        const extractFn = EXTRACTOR_MAP[stack.name]!;
        const label = displayLabel(stack);
        const result = await extractFn(stack.filePath);
        return { label, result };
      }),
    );

    for (const { label, result } of extractionResults) {
      if (result.ok) {
        layers.push(result.data);
      } else {
        errors.push(`${label}: ${result.error.message}`);
        // Failed extractions are skipped checks: the layer was detected but not
        // analyzed, so a clean result is not a clean bill — --strict must exit 3
        skippedChecks.push({
          check: `extract:${label}`,
          reason: result.error.message,
        });
        if (options.failFast) {
          spinner?.fail(`Failed to parse ${label}: ${result.error.message}`);
          return 2;
        }
      }
    }

    const parsedCount = extractionResults.filter(({ result }) => result.ok).length;
    if (errors.length === 0) {
      spinner?.succeed(
        `Parsed ${parsedCount} stack${parsedCount !== 1 ? "s" : ""}`,
      );
    } else {
      spinner?.warn(
        `Parsed ${parsedCount} stack${parsedCount !== 1 ? "s" : ""} with ${errors.length} error${errors.length !== 1 ? "s" : ""}`,
      );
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

  // Step 3.5: Load suppressions and partition signals
  const ignoreResult = await loadDriftlensIgnore(cwd);
  if (!ignoreResult.ok) {
    logger.warn(`Suppression error: ${ignoreResult.error.message}`);
  }
  const ignoreFile = ignoreResult.ok ? ignoreResult.data : { suppressions: [], renames: [] };
  const bulkSuppressions = await loadBulkSuppressions(cwd);

  // Scan source files for inline suppression annotations
  const sourceFiles = uniqueStacks.map((s) => s.filePath);
  const inlineSuppressions = await scanInlineSuppressions(sourceFiles);

  const store: SuppressionStore = {
    ignoreFile,
    inlineSuppressions,
    bulkSuppressions,
    configRules: resolvedConfig.rules,
  };

  const { active: allActiveSignals, suppressed: suppressedSignals } = partitionSignals(result.data, store);

  // Filter low-severity signals unless --verbose
  const isVerbose = options.verbose ?? false;
  let visibleSignals: DriftSignal[];
  let hiddenLowCount: number;

  if (isVerbose) {
    visibleSignals = allActiveSignals;
    hiddenLowCount = 0;
  } else {
    visibleSignals = allActiveSignals.filter((s) => s.severity !== "low");
    hiddenLowCount = allActiveSignals.length - visibleSignals.length;
  }

  // Apply --top N slicing (after severity filtering)
  let totalBeforeTop = visibleSignals.length;
  if (options.top !== undefined && options.top > 0 && visibleSignals.length > options.top) {
    visibleSignals = visibleSignals.slice(0, options.top);
  } else {
    totalBeforeTop = 0; // no truncation happened — don't show "Showing top N of M"
  }

  // --suppress-all: generate bulk suppression file from all current signals
  if (options.suppressAll && result.data.length > 0) {
    const entries = generateBulkSuppressions(result.data);
    const outputPath = `${cwd}/driftlens-suppressions.json`;
    await writeFile(outputPath, JSON.stringify(entries, null, 2) + "\n");
    if (!isQuiet) {
      process.stderr.write(`Wrote ${entries.length} suppression${entries.length !== 1 ? "s" : ""} to driftlens-suppressions.json\n`);
    }
  }

  // --prune-suppressions: warn about stale/unused entries
  if (options.pruneSuppressions) {
    const unused = findUnusedSuppressions(result.data, store);
    if (unused.length > 0) {
      for (const entry of unused) {
        process.stderr.write(`Unused suppression: ${entry.ruleId}${entry.entityPattern ? ` (${entry.entityPattern})` : ""}\n`);
      }
    }
  }

  // Warn about unused suppressions in verbose mode
  if (options.verbose) {
    const unused = findUnusedSuppressions(result.data, store);
    for (const entry of unused) {
      logger.warn(`Unused suppression: ${entry.ruleId}${entry.entityPattern ? ` (${entry.entityPattern})` : ""}`);
    }
  }

  // Step 4: Output results
  // Combine visible + suppressed (annotated) for output
  const annotatedSignals: DriftSignal[] = [
    ...visibleSignals,
    ...suppressedSignals.map((s) => ({
      ...s.signal,
      suppression: s.context,
    })),
  ];

  if (outputFormat === "json") {
    process.stdout.write(formatJsonOutput(annotatedSignals, errors, skippedChecks, { hiddenLowCount, totalBeforeTop }) + "\n");
  } else {
    if (visibleSignals.length === 0 && suppressedSignals.length === 0) {
      const totalEntities = layers.reduce(
        (sum, l) => sum + l.entities.length,
        0,
      );
      if (!isQuiet) {
        let msg: string;
        if (errors.length > 0) {
          // Not a clean bill \u2014 some detected stacks were never analyzed
          msg = `\x1b[33m\u26a0 No drift detected in ${layers.length} parsed stack${layers.length !== 1 ? "s" : ""} (${totalEntities} entities) \u2014 ${errors.length} stack${errors.length !== 1 ? "s" : ""} failed to extract, results may be incomplete\x1b[0m`;
        } else {
          msg = `\x1b[32m\u2713 No drift detected across ${layers.length} stack${layers.length !== 1 ? "s" : ""} (${totalEntities} entities)\x1b[0m`;
        }
        if (hiddenLowCount > 0) {
          msg += `\n\x1b[2m  ${hiddenLowCount} info-level finding${hiddenLowCount !== 1 ? "s" : ""} hidden (use --verbose)\x1b[0m`;
        }
        process.stdout.write(msg + "\n");
      }
    } else {
      process.stdout.write(formatTextOutput(annotatedSignals, { hiddenLowCount, totalBeforeTop }) + "\n");
    }

    // Surface parse errors in text mode (already shown via spinner in TTY, but silent in CI/pipes)
    if (errors.length > 0 && !isQuiet) {
      for (const error of summarizeErrorsForDisplay(errors)) {
        process.stderr.write(`\x1b[33m\u26A0 ${error}\x1b[0m\n`);
      }
    }
  }

  // Step 5: Write JSON output file if requested
  if (options.jsonOutput) {
    await writeFile(options.jsonOutput, formatJsonOutput(annotatedSignals, errors, skippedChecks, { hiddenLowCount, totalBeforeTop }) + "\n");
  }

  // Step 6: Exit code — only visible (non-low, unsuppressed) signals affect exit code
  if (visibleSignals.length > 0) return 1;
  if (options.strict && skippedChecks.length > 0) return 3;
  return 0;
}
