import { access } from "node:fs/promises";
import { join } from "node:path";

export interface DetectedStack {
  name: string;
  filePath: string;
}

const STACK_MARKERS: Array<{
  name: string;
  patterns: string[];
}> = [
  {
    name: "prisma",
    patterns: ["prisma/schema.prisma", "schema.prisma"],
  },
  {
    name: "openapi",
    patterns: [
      "openapi.yaml",
      "openapi.yml",
      "openapi.json",
      "swagger.yaml",
      "swagger.yml",
      "swagger.json",
    ],
  },
];

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function autoDetectStacks(
  cwd: string,
): Promise<DetectedStack[]> {
  const detected: DetectedStack[] = [];

  for (const marker of STACK_MARKERS) {
    for (const pattern of marker.patterns) {
      const fullPath = join(cwd, pattern);
      if (await fileExists(fullPath)) {
        detected.push({ name: marker.name, filePath: fullPath });
        break; // Only detect first matching pattern per stack
      }
    }
  }

  return detected;
}
