import { z } from "zod";

export const userBase = z.object({
  id: z.string(),
  email: z.string(),
});
