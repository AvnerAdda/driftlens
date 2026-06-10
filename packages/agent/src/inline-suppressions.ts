import { readFile } from "node:fs/promises";
import type { InlineSuppression } from "@driftlens/types";

/**
 * Pattern: // driftlens-ignore: DB003 -- reason text here
 * Also supports: // driftlens-ignore: DB003
 * And block comments: /* driftlens-ignore: DB003 -- reason * /
 */
const INLINE_PATTERN = /(?:\/\/|\/\*)\s*driftlens-ignore:\s*(\w+)(?:\s*--\s*(.+?))?(?:\s*\*\/)?$/;

/**
 * Scan source files for inline suppression annotations.
 * MVP scope: file-level — a driftlens-ignore comment anywhere in the file
 * suppresses all signals of that rule from that file.
 */
export async function scanInlineSuppressions(
  filePaths: string[],
): Promise<InlineSuppression[]> {
  const suppressions: InlineSuppression[] = [];

  for (const filePath of filePaths) {
    let content: string;
    try {
      content = await readFile(filePath, "utf-8");
    } catch {
      continue; // Skip files we can't read
    }

    for (const line of content.split("\n")) {
      const match = line.match(INLINE_PATTERN);
      if (!match) continue;

      const ruleId = match[1];
      const reason = match[2]?.trim();

      suppressions.push({
        filePath,
        ruleId,
        ...(reason ? { reason } : {}),
      });
    }
  }

  return suppressions;
}
