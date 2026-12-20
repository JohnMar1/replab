# RepLab Implementation Roadmap

**Status date:** 2026-12-19  
**Source of truth:** [`docs/spec.md`](./spec.md) (v0.1 draft)

This document records the audit of the existing proof of concept, the architectural
decisions taken to build the MVP, and the milestones with acceptance criteria.

## 1. Audit of the existing repository

What exists today:

- `lib/workouts/workout.js` — pure domain helpers (`startWorkout`, `emptySet`,
  `workoutExercise`, `optionalNumber`, `validSet`). Reused as-is by the new app.
- `lib/exercises/catalog.js` — four built-in exercises and one starter routine.
- `lib/analytics/metrics.js` — Epley e1RM, `exerciseObservations`, `quantile`,
  `compareGroups` with sample-size gating (n < 3 insufficient, 3–7 exploratory,
  8+ descriptive). Reused as-is by the new app.
- `fixtures/workouts.js` — twelve synthetic sessions with fictional context.
- `demo/` — browser-only vanilla JS demo with `localStorage`, a dependency-free
  Node static server, and four tabs (Today, Train, History, Progress).
- `tests/demo.test.js` — five tests covering the domain and analytics guardrails.
- `docs/spec.md` — full product and engineering specification.

### Spec coverage matrix

| Spec area | Status before rebuild | Notes |
| --- | --- | --- |
| Accounts, auth, user isolation | Missing | No server, no persistence beyond one browser |
| Exercise library | Partial | 4 static exercises; no custom exercises, muscles, aliases, or DB |
| Routines | Partial | One hard-coded starter routine; no builder, edit, duplicate, archive |
| Workout logging | Partial | Demo-only draft, load/reps/type only; no RPE, notes, drop/failure, rest timer, versioning |
| Pre-workout context | Partial | Sleep, energy, meal timing, caffeine only; no expanded fields, consent, standalone check-in |
| History & personal records | Partial | Read-only demo list; no detail view, editing, search, PRs |
| Performance analytics | Partial | e1RM chart + 3-factor comparison only; no filters, no volume, no date ranges |
| Context explorer | Partial | Median/IQR + missing count exist in analytics; UI lacks filters and caveats detail |
| Observational experiments | Missing | Not implemented |
| Public demo (synthetic) | Partial | Legacy static demo only; sample data separated by id prefix |
| Export & account deletion | Missing | Not implemented |
| Privacy & consent | Missing | Not implemented |
| Mobile-first responsive UI | Partial | Legacy demo has responsive CSS, dark/light via media query |
| Tests / CI | Partial | 5 unit tests; no integration, component, or E2E tests |

## 2. Architectural decisions

1. **Stack follows the spec:** Next.js App Router + React + TypeScript, Tailwind CSS
   v4, Drizzle ORM + versioned SQL migrations, Better Auth (email + password,
   database-backed sessions), Zod validation, Vitest, Recharts for charts.
2. **PostgreSQL everywhere, zero-infra local development.** Production/self-hosting
   uses PostgreSQL through `DATABASE_URL` (`pg`). When `DATABASE_URL` is not set,
   the app runs the same PostgreSQL dialect in-process through PGlite
   (`@electric-sql/pglite`) in `.data/pglite`. Both drivers share one Drizzle
   schema and the same SQL migrations. Trade-off: PGlite is single-process and
   intended for local development and tests, not for multi-instance production.
3. **Auth library instead of custom auth.** Better Auth owns `users`, `sessions`,
   `accounts`, and `verifications`. Application tables reference `users.id` with
   `ON DELETE CASCADE`. Every application query filters by the authenticated
   `userId`; repository functions never accept a user id from client input.
4. **Reuse the existing pure domain/analytics modules.** `lib/workouts/workout.js`,
   `lib/exercises/catalog.js`, `lib/analytics/metrics.js` and
   `fixtures/workouts.js` stay canonical and are imported by the TypeScript app.
   New server-side code wraps them; it does not fork their rules.
5. **Synthetic data stays separate.** Built-in exercises have `ownerId = null`.
   Synthetic sample workouts keep the `sample-` id prefix and are never written to
   user-owned tables; they are only combined with real data in explicitly labelled
   demo views/tables.
6. **Observational statistics remain descriptive.** The existing thresholds
   (<3 insufficient, 3–7 exploratory, 8+ descriptive), unknown-vs-zero handling,
   one-observation-per-workout rule, and "no causal claims" copy are preserved.
7. **Security defaults.** Passwords handled by Better Auth; sessions in HttpOnly,
   SameSite cookies; server actions validate input with Zod and re-check session
   and ownership; no secrets in the repository (`.env*` ignored, `.env.example`
   provided). The license remains undecided pending approval.
8. **Legacy demo.** `demo/` remains runnable via `npm run dev:legacy` during the
   transition and is retired once the new app reaches feature parity.

## 3. Milestones

### M0 — Audit and roadmap (done)

- Audit of existing code, spec coverage matrix, architecture decisions, milestones.
- Acceptance: this document exists and is consistent with the repository.

### M1 — Application foundation, schema, auth and isolation (done)

- Next.js App Router project, TypeScript strict mode, Tailwind design system with
  dark/light tokens, ESLint, Vitest, npm scripts.
- Full MVP Drizzle schema and initial SQL migration: auth tables, profiles
  (`users.timezone`, `users.units`), exercises, routines (+ exercises/sets),
  workouts (+ exercises/sets), check-ins, experiments (+ versions, observations),
  consents.
- Dual PostgreSQL driver (PGlite by default, `pg` when `DATABASE_URL` is set) and a
  migration runner (`npm run db:migrate`, also run before `npm run dev`).
- Better Auth email/password sign-up, sign-in, sign-out; protected app shell with
  Today/Train/History/Progress/Experiments navigation and mobile bottom bar;
  polished public landing page; loading, empty and error states.
- Session helpers (`requireUser`, `getOptionalUser`) and ownership test proving
  user A cannot read or mutate user B's data.
- Acceptance: fresh install runs migrations and starts; unauthenticated `/today`
  redirects to `/sign-in`; sign-up/sign-in/sign-out work end to end; schema and
  auth helpers covered by tests; `npm test`, `npm run lint`, `npm run typecheck`,
  and `npm run build` pass.

### M2 — Exercise library and routine builder (done)

- Seed the built-in catalog (migration/seed with stable ids, metric type, load
  convention, equipment, primary/secondary muscles).
- Exercise library page: search, muscle/equipment filter, custom exercise create
  and archive; custom exercises private to their owner.
- Routine builder: create/edit/duplicate/archive routine; add/reorder/remove
  exercises; target sets with rep range, optional load, RPE and rest seconds.
- Acceptance: routines persist per user; editing a routine never changes existing
  workout snapshots; user B cannot read/edit/duplicate user A's routine or custom
  exercise; validation rejects invalid targets; integration tests pass.

### M3 — Workout logging and pre-workout context (done)

- Start from routine snapshot or empty session; add/remove/reorder exercises and
  sets; log load/reps/RPE/set type/note; complete/uncomplete sets; validation by
  exercise metric type; nonnegative numbers, unknown ≠ zero.
- Autosave per change with optimistic `version` check and conflict/error state;
  interrupted session recovery without duplication.
- Finish (summary with unfinished sets) and abandon (explicit confirmation);
  editing finished workouts recomputes derived metrics later.
- Optional rest timer.
- Check-in bottom sheet: core fields (sleep duration, energy, meal timing,
  caffeine) + expandable fields (sleep quality, meal status, caffeine mg, stress,
  hydration, soreness, notes, tags); skip any/all; edit later; explicit consent
  copy. Unknown remains `null`.
- Acceptance: logging, refresh recovery, finish, abandon, check-in partial/unknown
  behavior covered by integration tests; user isolation tests.
- Notes: full-state autosave (`PATCH /api/workouts/[id]`) uses an optimistic
  `version` plus an idempotent `mutationId` so retries after lost responses do not
  duplicate writes; conflicts never overwrite silently and return the latest saved
  workout. Completed workflows keep plan/exercise snapshots immutable. Check-ins
  are upserted per workout (`PUT/DELETE /api/workouts/[id]/check-in`), record
  `optional_context` consent, and mark late entries `retrospective`.

### M4 - History, PRs, analytics and context explorer (done)

- History: list/calendar, filters, workout detail, edit, delete.
- Personal records per exercise and comparable load convention; best working set.
- Progress: e1RM trend chart + accessible table, volume, session frequency.
- Context explorer: exercise + factor selection (sleep duration/quality, energy,
  meal timing/status, caffeine, stress, soreness, workout time, exercise position,
  days since previous workout), filters (routine, position, rep range, RPE), group
  statistics (n, median, IQR, difference), missing/excluded counts, caveats,
  source table with sample/real labels; one observation per workout.
- Public `/demo` using synthetic fixtures only, no account required.
- Acceptance: analytics tests for e1RM, volume, warmups excluded, unsupported
  metrics, n-gating, missingness, grouping, dates/timezones; demo contains no
  user data; responsive chart with table alternative.
- Notes: completed workouts can be edited through `PATCH /api/workouts/[id]/edit`
  (optimistic version + idempotent mutation id, snapshots preserved) and deleted
  with cascade cleanup via `DELETE /api/workouts/[id]`. History filters by text,
  status and local month and renders a local-timezone calendar grid. Progress
  exercises are grouped by `exercise|metric|convention` so load conventions are
  never compared silently; each session yields at most one context observation.
  `lib/analytics/context.ts` computes all 11 factors, filters, missing/excluded
  counts, group statistics and caveats; unsupported outcomes and conventions
  report why instead of estimating. Sample (`source: "sample"`) and real logs
  stay separate.

### M5 — Observational experiments (done)

- Create experiment (question, factor, categories, exercise, outcome, filters,
  target N, date range); versioned criteria history; retrospective vs prospective
  label.
- Observation membership with inclusion/exclusion reasons traceable to workouts;
  results reuse `compareGroups`; archive and repeat with new criteria.
- Acceptance: version changes recorded; inclusion/exclusion traceable; small
  samples show honest insufficient/exploratory status; no causal claims.
- Notes: `/experiments` lists active and archived experiments and `/experiments/new`
  (or `?from=<id>` to repeat) registers criteria as version 1. Functional criteria
  changes create a new immutable `experimentVersions` snapshot and recompute
  membership rows for that version only; metadata-only edits of title or question
  keep the current version. Each criteria snapshot stores the factor's two
  categories, exercise metric/convention, filters, target N, date window and
  timezone. Date windows are labelled from the saved criteria's local registration
  date: past windows are retrospective, future windows prospective and
  overlapping/open windows mixed. Evaluation reuses `buildContextExplorer` and
  `compareGroups` from `lib/analytics`, so warm-ups stay excluded, missing context
  stays unknown, one completed workout contributes at most one observation, and
  the <3 / 3–7 / 8+ thresholds are preserved. Every completed workout is recorded
  in `experimentObservations` with `included`, an exclusion reason (outside date
  range, exercise not logged, missing context, filter mismatch, outcome
  unavailable/unsupported) and the criteria version; the detail page shows
  group medians/IQR, differences only when both groups reach n≥3, caveats and a
  traceable membership table. Experiments can be archived/restored and repeated
  as a separate version 1; the REST API exposes `GET/POST /api/experiments`,
  `GET/PATCH/DELETE /api/experiments/[id]` and
  `GET /api/experiments/[id]/results` with per-user ownership.

### M6 — Privacy, settings and release readiness (done)

- Settings: units (kg/lb), timezone, consent management, check-in deletion.
- Export (versioned JSON/CSV) and account deletion with cascade; isolation tests.
- Offline-friendly drafts, keyboard navigation, accessible charts, error toasts.
- Playwright E2E for the critical flow (sign up → routine → workout → check-in →
  finish → history → explorer → export/delete), Docker Compose + self-hosting docs,
  README refresh, LICENSE left unselected pending approval.
- Acceptance: E2E passes; export/deletion tested; no secrets or sensitive data in
  Git/logs; build/lint/tests green.
- Notes (M6a done): `/settings` now includes optional-context consent status/history
  with grant and withdraw actions (`lib/context/consent.ts`), and saving a check-in
  after withdrawal records a fresh explicit grant while keeping history. Data export
  lives in `lib/privacy/export.ts` / `lib/privacy/service.ts` behind
  `GET /api/export?format=json` and
  `GET /api/export?format=csv&dataset=workouts|check-ins|experiments|consents`
  (`no-store`, attachment filenames, CSV formula-injection escaping); the JSON bundle
  carries `schemaVersion: "1"`, user-scoped routines (nested exercises/sets), workouts
  (nested exercises/sets + snapshots), check-ins, experiments (criteria versions and
  observation membership) and consents, and excludes auth/credential tables.
  Bulk check-in deletion removes only the user's check-ins while leaving workouts
  intact; account deletion uses Better Auth `deleteUser` (password verified) and
  cascades sessions/accounts plus every user-owned table, then redirects to
  `/sign-in?deleted=1`. Tests in `tests/privacy.test.ts` cover export shape/escaping,
  ownership isolation, consent transitions, check-in deletion and account cascade.
  M6b notes: active workouts persist versioned, fingerprinted unsaved drafts in
  `localStorage` (`lib/workouts/local-draft.ts`); `components/active-workout.tsx`
  validates records, recovers a draft after reload only when its base version matches
  the server, clears invalid/stale/mismatched drafts, keeps offline edits locally, retries
  saves when back online, and clears drafts on finish, abandon, edit completion, conflict
  handling, sign-out and account deletion. `components/offline-notice.tsx` shows an
  app-wide offline state. Accessibility/PWA polish adds a skip-to-main link, an
  installable manifest (`app/manifest.ts` → `/manifest.webmanifest`) and icon metadata.
  Operations adds `GET /api/health` (database `select 1`, `no-store`, 200/503), a
  multi-stage non-root `Dockerfile`, `.dockerignore`, `compose.yaml` (PostgreSQL 16 +
  app with required password/secret), and `docs/self-hosting.md` covering Compose,
  manual Node/systemd/nginx, backups and the PGlite single-process caveat. Docker
  runtime was not available locally, so container config is validated by build/lint
  and the health endpoint is exercised by the E2E server readiness probe.
  E2E uses Playwright (`playwright.config.ts`, `scripts/e2e-server.mjs`) with a fresh
  isolated PGlite directory (`.data/e2e-pglite`) and production server on port 3100:
  `e2e/replab.spec.ts` covers sign-up, skip link, routine creation, check-in, autosave,
  offline draft failure/reload recovery/retry, finish/history, progress caveats,
  versioned experiment membership, consent history, JSON/CSV export privacy, bulk
  check-in deletion, sign-out draft clearing, password-confirmed account deletion
  cascade and rejection of deleted credentials. E2E also caught and fixed two real
  issues: same-origin validation now compares `Origin` against `Host`/`X-Forwarded-Host`
  (works behind proxies and when `request.url` differs), and Better Auth `deleteUser`
  is enabled in `lib/auth.ts`. `npm run test:e2e` builds then runs the suite.
  A full responsive audit (320/390/768/1024/1440px across public pages and every signed-in
  tab plus active workout, edit and check-in views) fixed horizontal overflow, squeezed
  set rows, clipped headers/frequency labels and tiny standalone tap targets. E2E now
  asserts no horizontal overflow on public pages at 320px and signed-in tabs at 320px
  and 768px.

### M7 — Specification verification pass (done)

- Full section-by-section audit recorded in [`docs/spec-compliance.md`](./spec-compliance.md),
  including remaining gaps, deliberate API deviations and unverified operations
  (licence selection, public HTTPS deployment, Docker runtime, check-in timing study).
- Completed workout detail now compares each exercise with the most recent earlier
  comparable completed session (`lib/analytics/comparison.ts`,
  `components/previous-session-comparison.tsx`), showing descriptive deltas in estimated
  1RM, working-set volume and working-set count, or honest first-session/unsupported
  labels. Active and edit workout screens show a read-only "Last time" reference from
  completed working sets (`lib/analytics/reference.ts`).
- Progress charts and session table accept date-range presets (`all`, 30, 90, 180, 365
  days) through a pure helper (`lib/analytics/ranges.ts`) and `buildExerciseProgress`
  `since` filtering; the range survives explorer filter submissions and shows in empty
  states and table captions.
- PWA MVP closed: production-only service worker (`public/sw.js`) with network-first
  navigations, `/offline` fallback page and cache-first immutable assets; it never
  caches API responses or private HTML. Better Auth rate limiting enabled in production
  with stricter rules for sign-in/sign-up (in-memory; documented as per-instance).
- Tests: analytics comparison, previous-reference and date-range tests added (68 tests
  total); E2E covers the comparison section on finish, range-filtered progress, offline
  fallback/manifest/service-worker serving and registration.

## 4. Post-MVP product milestones

The specification MVP is complete and verified in `docs/spec-compliance.md`. The next
phase turns it into a dependable, differentiated strength-training product. Milestones are
ordered by risk and dependency: verifiable delivery and portable data first, differentiated
analysis second, and interaction polish once the data and insight surfaces are stable.

### M8 — Production readiness, enriched demo and data portability (complete)

Priority 1. Make the application deployable with evidence, give visitors a realistic
interactive demo without accounts, and let users bring their history in as reliably as they
take it out.

- **CI and deployment evidence:** GitHub Actions workflow that runs lint, typecheck, unit
  tests and Playwright E2E on every push/PR, plus a Docker Compose + PostgreSQL job that
  builds the image, waits for health, verifies migrations/seeding and tears down. Local
  Docker runtime verification remains environment-dependent (Docker Desktop was not running
  during earlier work); CI is the repeatable evidence. Add a public HTTPS deployment runbook
  (reverse proxy/TLS, DNS, secrets, backups, upgrade/rollback, smoke checks).
- **Production env hardening:** fail production auth/startup when `BETTER_AUTH_SECRET` is
  missing or shorter than 32 characters, validate `BETTER_AUTH_URL` (HTTPS except loopback)
  and `DATABASE_URL` scheme, warn when production falls back to single-process PGlite, and
  expose `npm run preflight`. Keep a clearly development-only secret fallback for local
  work, tests and legacy demo.
- **Enriched public demo:** realistic multi-week synthetic training history generated by a
  deterministic fixture module, strictly separated from user data, with interactive
  Today/History/Progress/Context views backed by the same pure analytics functions. Every
  sample view is labelled as fictional, includes sample-size caveats and feature guardrail
  tests (no user data, `sample-` ids, descriptive-only wording).
- **Portable data in and out:** documented import format (`docs/import-format.md`) covering
  the RepLab JSON export (version 1) and a generic external-tracker CSV; an extensible
  `lib/imports/` adapter registry with a RepLab JSON adapter and a generic CSV adapter;
  owner-scoped preview + commit import API and Settings UI with file-size limits,
  validation, duplicate skipping, exercise resolution/creation, transaction atomicity and
  clear reporting; additional CSV exports (routines and per-session summary).
- **Acceptance:** CI workflow committed; env preflight rejects insecure production configs
  and accepts documented production values; demo has multiple exercises, sessions,
  check-ins and weeks with interactive tabs that fit mobile and desktop; a JSON export can
  be previewed, imported into another account, duplicate-checked and re-exported; generic
  CSV import handles quoted fields, unknown exercises and validation errors; all tests,
  lint, typecheck and E2E pass; docs updated.
- **Status:** complete. `.github/workflows/ci.yml` runs lint, typecheck, unit tests and
  Playwright plus a Docker Compose/PostgreSQL smoke job; it has not yet run on GitHub from
  this workspace. Local verification: 88 unit/integration tests, lint, typecheck, build
  and 5 Playwright specs pass, including the new demo-tab and cross-account CSV/JSON import
  flows at 320px. Docker still needs Docker Desktop running locally, so container runtime
  evidence comes from CI. The public deployment runbook (`docs/deployment.md`) documents
  DNS, TLS, Compose, smoke checks, backups, upgrades and rollback; no public host was
  provisioned. Imported workouts remap plan-snapshot and routine references so source
  account IDs never leak into the target account. License selection remains pending.

### M9 — Differentiated performance analytics (complete)

Priority 2. Extend analytics beyond single-exercise e1RM charts with transparent,
sample-size-gated analyses grounded in actual observations.

- **Session duration trend:** per-session duration points and a range-filtered trend
  table/chart, plus descriptive summaries that keep sample size visible and exclude
  abandoned workouts.
- **Training consistency:** weekly frequency, active weeks, current and longest week
  streaks and per-week session counts with explicit definitions; no opaque readiness score.
- **Repeat-load rep performance:** for comparable weighted exercises, group working sets by
  recorded load and compare best reps per session at the same load; show per-session
  observations, latest vs earliest only when at least 3 sessions exist at that load and an
  explicit insufficient/exploratory/descriptive label.
- **Traceable personalized insights:** deterministic insight objects derived from the user's
  completed workouts (consistency, session duration, e1RM change, supported context-factor
  comparisons), each with sample size, status, caveat text, and evidence workout/session
  references; no causal wording, no predictions, no composite scores. Surface on Today and
  Progress with expandable evidence.
- **Acceptance:** pure functions have unit tests for gating, exclusions, timezone/date
  handling and traceability; UI renders accessible tables/charts and empty/insufficient
  states; E2E covers at least one insight and repeat-load/consistency surface.
- **Status:** complete. `lib/analytics/insights.ts` adds shared sample-size tiers
  (`n<3` insufficient, 3–7 exploratory, 8+ descriptive), the range-filtered session
  duration trend (completed workouts only, captured session timezone), Monday-based
  training consistency (all-history active weeks, current/longest week streaks, 8-week
  window, explicit definitions, no readiness score), repeat-load rep performance for
  weighted working sets grouped by exact recorded load with one observation per workout
  (latest vs earliest only at `n≥3`) and deterministic traceable insights (consistency,
  duration, e1RM change and supported observational context-factor comparisons with
  evidence workout/session references). `components/insights-panel.tsx` and
  `components/analytics-sections.tsx` render them on Today, Progress and the synthetic
  `/demo`; kg values are converted for lb accounts. Unit coverage lives in
  `tests/insights.test.ts`; Playwright covers signed-in insight evidence, repeat-load
  gating, the demo M9 sections and 320px no-overflow checks.

### M10 — Gym-ready workout experience and UI polish (complete)

Priority 3. Reduce taps and cognitive load during real gym use and make the whole product
feel like one coherent, original tool.

- **Active workout usability audit:** quick apply of the previous comparable session's
  load/reps to empty sets, one-tap rest timer controls and clearer rest state, set-row
  readability at arm's length, keyboard/input-mode ergonomics, finish/abandon safety, and
  draft/conflict messaging.
- **Routine and history polish:** faster routine start, duplicate/edit clarity, previous
  reference visibility on completed workouts, search/filter affordances and empty states
  for real usage phases.
- **Design-system pass:** stronger dashboard hierarchy on Today, consistent spacing,
  typography, cards, iconography and chart styling across mobile and desktop; meaningful
  loading, empty, offline and error states; remove decorative or nonfunctional controls.
- **Acceptance:** Playwright covers real mobile flows (set logging, rest timer, apply last
  time, navigation, offline state) at phone widths with no horizontal overflow; visual
  hierarchy and state coverage reviewed across every signed-in screen; no regressions in
  existing E2E journey.
- **Status:** complete. Active workouts gained "Apply last time" (fills only empty normal set
  rows from the previous comparable session as editable hints, never auto-completing or
  overwriting typed values), a sticky rest timer with one-tap +30s/+1m/skip controls and a
  per-exercise manual start, clearer large-touch set rows (48px inputs, larger set numbers,
  stronger completed styling) and existing finish/abandon/draft-conflict safety preserved.
  Routines already expose one-tap start/duplicate/edit/archive with clear labels, History has
  search/status/month filters, calendar and empty states, and completed workouts keep their
  previous-session comparison. Docs/README updated. Verification: 103 unit/integration tests
  plus 6 Playwright specs pass, including a new 320px flow covering routine save, set logging,
  rest timer controls, finish and apply-last-time with no horizontal overflow; existing
  journey, demo, import/export, offline and signed-in 320/768px specs remain green.
  Remaining external items from M8 are unchanged (CI not yet run on GitHub, no live Docker
  daemon for container smoke, public host/DNS not provisioned, license pending approval).
