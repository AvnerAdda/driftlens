# DriftLens

**Cross-stack drift detection.** One scan across your database schema, API contracts, frontend types, and infrastructure config — catching the inconsistencies that single-layer tools can't see.

A Prisma column goes nullable, but your OpenAPI spec still promises the field is required. Your generated SDK types it as non-null. A client crashes in production, and no linter, type-checker, or spec validator ever saw it coming — because each one only watches its own layer. DriftLens correlates entities *across* those boundaries.

```text
packages/prisma/schema.prisma
  error  Nullable mismatch: 'userId' in 'DestinationCalendar' is optional in
         database but required in api                                    DB002
  error  API schema 'BookingReference' references property 'eventUid' which
         no longer exists in database model 'BookingReference'           DB004

✖ 2 drift issues (2 errors)
```

*(Real findings from a public production codebase.)*

## What it checks

| Layer | Formats |
| --- | --- |
| Database | Prisma (single & multi-file schemas) |
| API | OpenAPI / Swagger 3.0 and 3.1 (multi-spec aware) |
| Frontend | TypeScript types, Zod schemas (v3 & v4, runtime introspection) |
| Infrastructure | Docker Compose, dotenv |

11 deterministic rules cover type mismatches, nullability contract violations, deleted-but-still-documented fields, enum divergence, array/scalar conflicts, unexposed relations, and Zod `.nullish()` vs Prisma nullable semantics. Matching runs through a DB-outward entity registry (exact → affix → plural → field-overlap tiers, versioned-DTO aware) rather than naive name similarity, which is what keeps the false-positive rate low on real-world DTO-heavy codebases.

## Quick start

```bash
git clone https://github.com/AvnerAdda/driftlens.git
cd driftlens && npm install && npm run build

cd /path/to/your/project
node /path/to/driftlens/packages/agent/dist/bin.js scan
```

npm package (`npx driftlens`) coming with the public beta.

Zero config: stacks are auto-detected, including pnpm/npm workspace monorepos. Optional `driftlens.json` (JSONC) for rule levels and file targeting.

## Output & CI

- ESLint-style grouped output; `--format json|sarif|markdown`; `--json-output <file>` for dual output
- Exit codes: `0` clean · `1` drift found · `2` tool error · `3` checks skipped (`--strict`)
- Failed extractions are reported as skipped checks, never silent — a scan that couldn't see your schema won't claim you're clean
- 4-layer suppression: inline `// driftlens-ignore: RULE`, `.driftlensignore` (YAML with expiry/ownership), config rule levels, and bulk `driftlens-suppressions.json` via `--suppress-all`

## How it works

Three stages: **Parse** (dedicated parsers per format — `@mrleebo/prisma-ast`, `@scalar/openapi-parser`, `ts-morph`, Zod runtime introspection) → **Detect** (deterministic cross-layer rules over a pre-computed entity registry) → **Report**. No LLM required for any of the above; an optional semantic-verification tier for classifying intentional-vs-accidental drift is in development.

## Status

Working pre-beta, validated against six large open-source codebases (Cal.com, Formbricks, Trigger.dev, Dub, and others) with manually verified precision. 307 tests. Known limitation: Zod extraction uses runtime introspection and needs the target project's dependencies installed.

## Monorepo layout

```text
packages/
  types/        shared domain types (LayerState, DriftSignal)
  mcp-server/   layer extractors (Prisma, OpenAPI, TypeScript, Zod, Compose, dotenv)
  analysis/     cross-layer rules, entity registry, suppression
  agent/        CLI (driftlens scan)
```
