import { z } from "zod";

export const userValidation = z.object({
  id: z.string(),
  email: z.string().email(),
});