import { z } from "zod";

export const noteRouter = {
  create: {
    input: z.object({ title: z.string() }),
  },
};
