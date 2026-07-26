import { z } from "zod";

export const CustomerResponseSchema = z.object({
  id: z.string(),
  externalId: z.string().nullable(),
});