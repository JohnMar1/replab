# RepLab

Track your training. Understand your performance.

RepLab is an independent, mobile-first strength-training tracker and personal performance
explorer. It connects workout performance to optional training context (sleep, energy,
meal timing, caffeine, stress, soreness and more) using transparent, descriptive
comparisons — never causal claims.

This repository contains the production MVP built from
[`docs/spec.md`](docs/spec.md). Implementation progress and acceptance criteria are
tracked in [`docs/roadmap.md`](docs/roadmap.md); the section-by-section audit against
the specification, including remaining gaps, lives in
[`docs/spec-compliance.md`](docs/spec-compliance.md).

## Stack

- **Next.js 16** (App Router, React 19, TypeScript strict)
- **Tailwind CSS v4** design tokens with dark and light themes
- **PostgreSQL + Drizzle ORM** with committed SQL migrations (`drizzle/`)
- **PGlite** for zero-infrastructure local development and tests (same PostgreSQL dialect)
- **Better Auth** (email + password, database-backed sessions, HttpOnly cookies)
- **Zod** validation, **Vitest** tests, **Recharts** charts
- Pure domain and analytics modules in `lib/workouts`, `lib/exercises`,
  `lib/analytics` reused from the original proof of concept

## Quick start

Requires Node.js 20.12+ and npm.

```sh
npm ci
npm run dev
```

`npm run dev` applies pending database migrations and starts the app at
http://localhost:3000. With no environment variables, RepLab stores data in an
in-process PostgreSQL database under `.data/pglite` — no Docker or database server
is required for local development.

Create an account at `/sign-up`, or explore the synthetic data preview at `/demo`
(no account required, fictional records only).

Once you have finished sessions, `/history` lists and filters them with a local-timezone
calendar, and `/progress` shows estimated 1RM trends, working-set volume, session
frequency, personal records and the observational context explorer. Progress lets you
pick an exercise and a date range (all time or last 30/90/180/365 days) for the charts
and session table. Each exercise card in an active or edited workout shows a read-only
"Last time" reference from the latest earlier comparable session, and completed workout
details compare each exercise with its previous comparable session (estimated 1RM,
working-set volume and working-set count). Completed workouts can be edited from their
detail page; deleting a workout cascades its exercises, sets and attached check-in. The
explorer reports sample sizes, missing/excluded counts and caveats, hides differences
until both groups have at least 3 observations, and treats every result as descriptive
rather than causal.

`/experiments` lets you register an observational question over an exercise,
context factor, outcome, optional filters, target observation count and date
window. Criteria are versioned: editing functional criteria adds an immutable
criteria snapshot and recomputes observation membership for the new version,
while title/question edits keep the current version. Each completed workout is
recorded with its inclusion status and exclusion reason, and results reuse the
same small-sample gating (<3 insufficient, 3–7 exploratory, 8+ descriptive) as
the explorer. Experiments can be archived, restored or repeated as a new
experiment; retrospective and prospective date windows are labelled and results
never claim causation.

`/settings` shows optional-context consent status and history with grant/withdraw
controls, a versioned full JSON export (schema version 1) plus CSV downloads for
workouts/sets, check-ins, experiment criteria versions and consent history, bulk
check-in deletion (workouts kept), and permanent account deletion with password and
typed confirmation. Exports are scoped to the signed-in user and never include
passwords, session tokens or synthetic demo data.

Active workouts also keep unsaved edits in a versioned, device-local draft. If a save
fails offline, the draft is restored after reload only when it matches the server
version, and saving retries when connectivity returns; drafts are cleared when a
workout is finished, abandoned, edited to completion, resolved after a conflict,
signed out, or the account is deleted. The app includes keyboard skip navigation, a
web manifest/icon, a production-only service worker (`public/sw.js`) that serves a
static `/offline` fallback for failed navigations and caches immutable assets without
caching API responses or private HTML, and app-wide offline notices. Full offline write
queues remain P1. `GET /api/health` is a lightweight readiness probe (`select 1`,
`no-store`, 200/503) for container and proxy checks.

### Configuration

Copy `.env.example` to `.env` if you want to override defaults:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string. When omitted, PGlite is used. |
| `BETTER_AUTH_SECRET` | Secret for session signing. Required in production; a development-only fallback is used locally. |
| `BETTER_AUTH_URL` | Public origin, e.g. `http://localhost:3000` (or `http://localhost:3001` if the port changes). |

Never commit `.env` files or credentials.

### Self-hosting

For Docker Compose, manual Node/systemd/nginx deployment, backups/restores and the
PGlite single-process caveat, see [`docs/self-hosting.md`](docs/self-hosting.md). For a
production Node server without Docker, run `npm run db:migrate` against your
PostgreSQL `DATABASE_URL`, then `npm run build && npm start` with `BETTER_AUTH_SECRET`
and `BETTER_AUTH_URL` set.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Migrate the local database and start Next.js in development |
| `npm run build` / `npm start` | Production build and serve |
| `npm test` | Run Vitest unit and integration tests |
| `npm run test:watch` | Run tests in watch mode |
| `npm run test:e2e` | Build production output and run the Playwright journey against an isolated test database |
| `npm run lint` | ESLint (Next.js core web vitals + TypeScript rules) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run db:generate` | Generate a new SQL migration from schema changes |
| `npm run db:migrate` | Apply pending migrations with PGlite or `DATABASE_URL` |
| `npm run dev:legacy` | Run the original zero-dependency static demo in `demo/` |

## Project layout

```text
app/                routes, server actions, pages and API handlers
components/         UI primitives and feature components
lib/workouts/       pure workout domain logic (reused)
lib/exercises/      built-in exercise catalog (reused)
lib/analytics/      pure analytics functions and sample-size guardrails (reused)
lib/experiments/    observational experiment criteria, evaluation and persistence
lib/privacy/        versioned JSON/CSV export builders and deletion services
lib/db/             Drizzle schema, connection (PGlite/pg), migrations runner
lib/auth/           session helpers and ownership boundaries
lib/validation/     Zod schemas for server actions
fixtures/           synthetic demo workouts only
drizzle/            committed SQL migrations
scripts/            migration CLI and isolated E2E server
tests/              Vitest unit and integration tests
e2e/                Playwright end-to-end journey tests
docs/               specification, roadmap, compliance analysis and self-hosting guide
public/             static icons, assets and the service worker
demo/               legacy static proof-of-concept demo (retired at parity)
```

`Dockerfile`, `.dockerignore` and `compose.yaml` provide a container deployment path.

## Security and data model notes

- Every application table is scoped to the authenticated user; repository and action
  code validates the session server-side and filters by owner id.
- Workouts capture an immutable exercise snapshot so catalog edits never rewrite
  recorded history.
- At most one active workout per user is enforced by a partial unique index.
- At most one check-in per workout is enforced by a unique index; `null` context
  fields mean unknown and are never treated as zero.
- API responses set `Cache-Control: no-store`; state-changing handlers validate
  same-origin requests; Better Auth rate limiting is enabled in production for the
  sign-in and sign-up endpoints (in-memory per process - use shared storage or an
  edge limiter for multi-instance deployments).
- Synthetic sample records keep the `sample-` identifier prefix and are never written
  to user-owned tables.

## Testing

```sh
npm test
npm run lint
npm run typecheck
npm run build
```

Tests run against an in-memory PGlite database with the committed migrations applied.
The original analytics guardrail tests (Epley e1RM eligibility, one observation per
workout, sample-size gating, missing-context handling) remain in place, alongside
integration tests for auth isolation, routines, workout autosave, check-ins, completed
workout editing/deletion, the analytics/context explorer engine, previous-session
comparisons and date-range filtering, observational experiments (timing labels,
criteria versioning, membership traceability, sample-size gating, archive/repeat and
ownership isolation), and privacy controls (versioned JSON/CSV exports with
formula-injection escaping, consent grant/withdraw history, bulk check-in deletion and
account cascade deletion).

End-to-end tests use Playwright with Chromium (`npx playwright install chromium` once):

```sh
npm run test:e2e
```

`playwright.config.ts` launches `scripts/e2e-server.mjs`, which rebuilds a fresh
isolated PGlite directory at `.data/e2e-pglite` (never your development data), applies
migrations, and serves the production build on `http://127.0.0.1:3100`. The journey
covers sign-up, keyboard skip link, routine creation, check-in, autosave, offline draft
recovery, finish/history, default and range-filtered progress charts, versioned
experiment membership, consent history, JSON/CSV exports, bulk check-in deletion,
sign-out draft clearing and password-confirmed account deletion. It also checks the
offline fallback page, manifest and service-worker registration, and that public pages
and signed-in tabs do not overflow horizontally at 320px mobile and 768px tablet widths.

## License

The license is pending confirmation and has not been selected yet.
