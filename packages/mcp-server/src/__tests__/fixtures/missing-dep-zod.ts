// Simulates scanning a project whose dependencies are not installed
import { z } from "package-that-is-not-installed-xyz";

export const RoleEnum = z.enum(["ADMIN", "USER"]);

export const OrphanSchema = z.object({
	id: z.string(),
	email: z.string().nullable(),
	nickname: z.string().optional(),
	bio: z.string().nullish(),
	tags: z.array(z.string()),
	status: RoleEnum,
	roles: z.array(RoleEnum),
	metadata: z.record(z.string(), z.unknown()),
});
