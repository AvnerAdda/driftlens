import { Command } from "commander";
import { version } from "./version.js";
import { scan } from "./commands/scan.js";

export async function run(argv: string[] = process.argv): Promise<void> {
  const program = new Command();

  program
    .name("driftlens")
    .description(
      "Cross-stack drift detection — find inconsistencies between your database, API, and frontend",
    )
    .version(version);

  program
    .command("scan", { isDefault: true })
    .description("Scan for drift across detected stacks")
    .option("--format <format>", "Output format: text, json", "text")
    .option("-q, --quiet", "Show errors and result summary only")
    .option("-v, --verbose", "Show detailed processing info")
    .option("--debug", "Show internal state and debug info")
    .option("--strict", "Exit 3 when checks are skipped")
    .option("--json-output <file>", "Write JSON report to file")
    .action(async (options) => {
      const exitCode = await scan(process.cwd(), {
        format: options.format,
        quiet: options.quiet,
        verbose: options.verbose,
        debug: options.debug,
        strict: options.strict,
        jsonOutput: options.jsonOutput,
      });
      process.exit(exitCode);
    });

  await program.parseAsync(argv);
}
