import { Command } from "commander";
import { VERSION } from "./version.js";
import { scan } from "./commands/scan.js";

export async function run(argv: string[] = process.argv): Promise<void> {
  const program = new Command();

  program
    .name("driftlens")
    .description(
      "Cross-stack drift detection — find inconsistencies between your database, API, and frontend",
    )
    .version(VERSION);

  program
    .command("scan", { isDefault: true })
    .description("Scan for drift across detected stacks")
    .option("--format <format>", "Output format: text, json, sarif, markdown", "text")
    .option("-q, --quiet", "Show errors and result summary only")
    .option("-v, --verbose", "Show detailed processing info")
    .option("--debug", "Show internal state and debug info")
    .option("--strict", "Exit 3 when checks are skipped")
    .option("--fail-fast", "Stop on first error")
    .option("--json-output <file>", "Write JSON report to file")
    .option("--top <number>", "Show only the top N highest-severity findings", parseInt)
    .option("--suppress-all", "Generate bulk suppression file from current findings")
    .option("--prune-suppressions", "Warn about unused suppression entries")
    .action(async (options) => {
      const exitCode = await scan(process.cwd(), {
        format: options.format,
        quiet: options.quiet,
        verbose: options.verbose,
        debug: options.debug,
        strict: options.strict,
        failFast: options.failFast,
        jsonOutput: options.jsonOutput,
        top: options.top,
        suppressAll: options.suppressAll,
        pruneSuppressions: options.pruneSuppressions,
      });
      process.exit(exitCode);
    });

  await program.parseAsync(argv);
}
