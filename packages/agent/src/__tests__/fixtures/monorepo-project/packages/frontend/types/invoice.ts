import { z } from "zod/v4";

export const invoiceSchema = z.object({
  total: z.number(),
});