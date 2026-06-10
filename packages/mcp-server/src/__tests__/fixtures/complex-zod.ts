import { z } from "zod";

export const StatusEnum = z.enum(["ACTIVE", "INACTIVE", "SUSPENDED"]);

export const AddressSchema = z.object({
  street: z.string(),
  city: z.string(),
  country: z.string(),
  zip: z.string().optional(),
});

export const ProfileSchema = z.object({
  id: z.number(),
  bio: z.string().nullish(),
  avatar: z.string().nullable(),
  status: StatusEnum,
  scores: z.array(z.number()),
  tags: z.array(z.string()).nullable(),
  address: AddressSchema.nullable(),
  metadata: z.record(z.string(), z.unknown()),
});

// Should be ignored — not a z.object()
export const JustAString = z.string();

// Non-Zod export — should be ignored
export const SOME_CONSTANT = 42;
export function helperFn() { return "hi"; }
