import { z } from "zod";

export const customerActionSchema = z.object({
  name: z.string(),
});