import { bench, describe } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { discoverFiles } from "../file-discovery.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const monorepoFixture = join(__dirname, "fixtures", "monorepo-project");

describe("file discovery benchmarks", () => {
  bench("discovers stack files in monorepo fixture", async () => {
    await discoverFiles({ cwd: monorepoFixture });
  });
});