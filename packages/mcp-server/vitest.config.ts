import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    include: ["src/__tests__/**/*.test.ts"],
    benchmark: {
      include: ["src/__tests__/**/*.bench.ts"],
    },
  },
});
