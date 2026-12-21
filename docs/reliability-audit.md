# Reliability and privacy audit

**Date:** 2026-12-20  
**Scope:** Current uncommitted RepLab changes, including training exposure, the
weekly session goal, export coverage, local multisource analytics, migration
metadata, and the synthetic-data browser flow.

## Findings and changes

- Fixed muscle-exposure date grouping to use the account's current Settings
  timezone consistently. A regression test covers a UTC Sunday that is Monday
  in the saved `Asia/Tokyo` timezone.
- Kept the local multisource viewer disabled in production for configurable
  paths. The production E2E harness can read only the exact, checked-in
  `fixtures/multisource-sample.json` path and only with its explicit test flag;
  host and canonical auth origin must still be loopback.
- Added checks for the production fixture exception, alongside existing checks
  for hostile/malformed Host values and non-loopback auth origins.
- Confirmed the weekly goal is optional, bounded to 1–14 in both validation and
  the database, uses completed sessions and the account timezone, is exported,
  and does not change workouts.
- Confirmed the local dataset path remains Git-ignored. Personal local data was
  not opened or included in tests, fixtures, logs, screenshots or this report.

## Verification

| Check | Result |
| --- | --- |
| `npm run lint` | Passed |
| `npm run typecheck` | Passed |
| `npm test` | Passed — 135 tests in 16 files |
| `npm run test:e2e` | Passed — production build and 6 Playwright tests |
| `npx drizzle-kit check` | Passed |
| `git diff --check` | Passed; Git printed only existing LF/CRLF normalization warnings |

The browser suite used an isolated `.data/e2e-pglite` database and the synthetic
multisource fixture. The development database at `.data/pglite` was not touched.
No migration was applied to an external or personal database.

## Dependency-audit caveat

`npm audit --omit=dev --audit-level=high` reports four **moderate** findings
through `drizzle-kit@0.31.11` → `@esbuild-kit/esm-loader` →
`@esbuild-kit/core-utils` → `esbuild@0.18.20` (GHSA-67mh-4wv8-2f99). The
affected package is a migration/build tool chain; this is not an application
endpoint or a running production esbuild server. Current direct esbuild
versions used by the app toolchain are newer.

The automated fix offered by npm is a breaking downgrade to `drizzle-kit@0.18.1`,
which is incompatible with the current Better Auth peer requirement and project
configuration. A trial of `drizzle-kit@1.0.0-beta.1` was also rejected by its
own CLI because it requires a newer Drizzle ORM; npm marks that beta as
superseded by an RC. No forced downgrade or unverified override was applied.
Revisit this once a compatible stable Drizzle Kit / ORM pair is available, then
rerun migration generation/checks and the full test suite.

## Deliberate limits

- Automated tests use synthetic data only. The private export and development
  database were not inspected as part of this pass.
- No migration was run against a production or user-owned database.
- This is a repository reliability pass, not a medical, privacy-law, or external
  penetration assessment.
