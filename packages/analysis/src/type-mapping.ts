/** Maps normalized Prisma types to compatible OpenAPI types */
const PRISMA_TO_OPENAPI: Record<string, string[]> = {
  string: ["string"],
  integer: ["integer", "number"],
  bigint: ["integer", "number", "string"],
  number: ["number"],
  boolean: ["boolean"],
  object: ["object"],
};

export function areTypesCompatible(
  prismaType: string,
  openapiType: string,
): boolean {
  const compatible = PRISMA_TO_OPENAPI[prismaType];
  if (!compatible) {
    // Unknown Prisma type — check exact match (e.g., custom enum names)
    return prismaType.toLowerCase() === openapiType.toLowerCase();
  }
  return compatible.includes(openapiType);
}
