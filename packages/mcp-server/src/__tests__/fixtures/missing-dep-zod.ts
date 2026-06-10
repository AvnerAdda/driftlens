// Simulates scanning a project whose dependencies are not installed
import { z } from "package-that-is-not-installed-xyz";

export const OrphanSchema = z.object({ id: z.string() });
