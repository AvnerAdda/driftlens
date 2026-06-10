import { z } from "zod";

export const UserSchema = z.object({
  id: z.number(),
  name: z.string(),
  email: z.string().nullable(),
  role: z.enum(["ADMIN", "USER"]),
  isActive: z.boolean(),
});

export const PostSchema = z.object({
  id: z.number(),
  title: z.string(),
  content: z.string().nullable(),
  authorId: z.number(),
  published: z.boolean(),
  tags: z.array(z.string()),
});
