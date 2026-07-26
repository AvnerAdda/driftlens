import { z } from "zod";

export const apiKeySchema = z.object({
  expiresAt: z.enum(["30days", "90days", "1year", "never"]),
});