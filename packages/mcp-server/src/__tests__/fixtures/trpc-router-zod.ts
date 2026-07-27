import { initTRPC } from "@trpc/server";
import { z } from "zod";

const t = initTRPC.create();

export const noteRouter = t.router({
  create: t.procedure
    .input(
      z.object({
        title: z.string(),
        body: z.string().optional(),
      }),
    )
    .mutation(async ({ input }) => ({ id: 1, ...input })),

  list: t.procedure
    .input(z.object({ limit: z.number() }))
    .output(
      z.object({
        id: z.number(),
        title: z.string(),
        status: z.enum(["DRAFT", "PUBLISHED"]),
      }),
    )
    .query(async () => ({ id: 1, title: "hello", status: "DRAFT" as const })),

  settings: t.router({
    update: t.procedure
      .input(z.object({ theme: z.enum(["LIGHT", "DARK"]) }))
      .mutation(async () => true),
  }),
});
