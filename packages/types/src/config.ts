import { z } from "zod";

export const RuleLevelSchema = z.enum(["error", "warn", "off"]);

export const ConfigSchema = z.object({
  $schema: z.string().optional(),
  extends: z.array(z.string()).optional(),
  rules: z.record(RuleLevelSchema).optional(),
  files: z
    .object({
      include: z.array(z.string()).optional(),
      ignore: z.array(z.string()).optional(),
    })
    .optional(),
  overrides: z
    .array(
      z.object({
        files: z.array(z.string()),
        rules: z.record(RuleLevelSchema),
      }),
    )
    .optional(),
});
export type Config = z.infer<typeof ConfigSchema>;
