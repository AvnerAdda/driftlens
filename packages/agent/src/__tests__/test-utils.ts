import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));

// Reuse mcp-server fixtures
export function fixture(name: string): string {
  return join(__dirname, "..", "..", "..", "mcp-server", "src", "__tests__", "fixtures", name);
}
