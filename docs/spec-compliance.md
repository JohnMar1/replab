# Spec compliance analysis

**Spec:** [`docs/spec.md`](./spec.md) v0.1 (draft)  
**Audit date:** 2026-12-20  
**Verification:** `npm run lint`, `npm run typecheck`, `npm test` (135 tests in 16 files),
`npm run test:e2e` (6 Playwright tests against a production build), `npx drizzle-kit check`.
See [`docs/reliability-audit.md`](./reliability-audit.md) for the latest deep-debug pass
and its dependency-audit caveat.

This document checks the implementation against the specification section by section.
Statuses are deliberately conservative: **Implemented** means the behavior exists with
evidence (code and tests); **Partial** means a documented subset works; **Not
implemented / deferred** or **Not applicable** is called out with a reason rather than
implied.

## Summary of gaps and deliberate deviations

| Item | Status | Notes |
| --- | --- | --- |
| Standalone check-in creation, ambiguous pairing review, manual link/unlink | Not applicable to current flow | Check-ins are only created from a workout (`PUT /api/workouts/[id]/check-in`) and are unique per workout. There is no unpaired check-in to link, so pairing/ambiguous-match UI is not reachable. If standalone check-ins are added later, the six-hour pairing flow and manual unlink must ship with them. |
| Median core check-in completion under 10 seconds | Unverified | Fast check-in defaults exist (sleep, energy, meal timing, caffeine) in the bottom sheet, but no tester timing study has been run. |
| Session-duration trend and rep-performance-at-same-load | Implemented | Session duration trend over completed sessions with a range filter; repeat-load rep performance groups comparable working sets by exact recorded load with samples below 3 sessions hidden from comparisons. Progress also covers e1RM, volume, working sets, weekly frequency/consistency and traceable insights. |
| Full offline read/write queue | Deferred (P1 by spec) | MVP has versioned device-local drafts, retry, conflict handling and a narrow service worker with an offline fallback page. Offline writes await connectivity; no background queue. |
| Public HTTPS demo deployment | Not done | `/demo` runs locally with synthetic records; no public deployment or hosting account is included. Docker Compose/self-hosting docs are provided. |
| License | Pending approval | Spec proposes MIT; the license has not been selected and no `LICENSE` file exists. |
| Docker runtime verification | Not run locally | Containers/Compose/health endpoint were validated by config review, build/lint and the E2E health probe; Docker was unavailable on the audit machine. |
| Rate limiting | Partial | Better Auth rate limiting is enabled in production for auth endpoints (in-memory, per process). Ordinary application API routes are not individually rate limited; a multi-instance deployment needs shared storage. |
| Onboarding goals / guided setup | Partial | A user-set weekly session target is configurable in Settings and shown against completed sessions on Today. There is still no step-by-step onboarding wizard or starter-routine chooser. |
| Routine preview before saving | Partial | The routine editor shows the structured plan while editing; there is no separate post-build preview step. |
| Conceptual API endpoints | Deviated intentionally | See section 10 below: check-ins are nested under workouts, progress/context are server-rendered pages, exports use `GET /api/export`. |

## 1. Product definition — Implemented

RepLab is a standalone, mobile-first strength-training tracker with optional context
comparisons. Analytics and copy stay descriptive (no causal claims, no medical
diagnosis, no readiness scores). Local development requires no paid or external
service (PGlite default). The public repository lacks a selected license (see summary).

Evidence: `app/`, `lib/analytics/`, `lib/context/`, `docs/spec.md`.

## 2. Scope and priorities — P0 implemented, P1 mostly deferred

| Priority | Status | Notes |
| --- | --- | --- |
| P0: account, exercise library, logger, routines, history, fast check-in, charts, explorer, experiments, demo, export/deletion | Implemented | Each item has UI, persistence and tests; see sections below. |
| P1: offline-first logging, weekly reports, data import, more comparisons, richer routine editor, notifications, accessible charts, performance testing | Partial | Offline drafts, accessible chart tables and responsive/performance-conscious UI exist. Weekly reports, import adapters, notifications and broader comparison tooling are deferred. |
| P2: wearables, progression rules, AI explanations, connectors | Not implemented | Out of MVP scope. |
| No AI dependency in MVP | Implemented | All computations are deterministic and testable. |

## 3. User flows

### Onboarding — Partial

- Landing page with concrete value, demo link and sign-up/sign-in: implemented.
- Demo uses synthetic data only: implemented (`fixtures/workouts.js`, `lib/analytics/sample.ts`, `/demo`).
- Units, timezone and an optional self-set weekly session target are configurable in Settings (`app/(app)/settings/page.tsx`, `components/settings-form.tsx`). The target is compared with completed sessions on Today; there is no onboarding wizard or starter-routine chooser during sign-up. Users can create a routine or start an empty workout from Train.
- Optional context purpose and explicit consent are explained in the check-in sheet and Settings before/save-with check-in; core tracking works with context ignored or consent withdrawn.
- No historical data required; empty states guide users without fake scores.

### Workout planning — Implemented (preview partial)

- Create, edit, duplicate and archive routines; title, description and optional folder (`components/routine-builder.tsx`, `lib/routines/service.ts`, `tests/routines.test.ts`).
- Catalog search by name/equipment/aliases and metric filter; custom exercises private to owner and archivable (`lib/exercises/repository.ts`, `tests/routines.test.ts`).
- Ordered exercises with working-set count, target rep range, optional target load/RPE and rest time.
- Completed workouts keep immutable snapshots; routine edits never mutate them (`tests/workouts.test.ts`, "keeps plan snapshots immutable").
- Start from a routine or an empty workout; starting stores a `planSnapshot` captured at start.

### Before training — Implemented (standalone pairing not applicable)

- Starting a workout opens an optional check-in bottom sheet (`components/ui/sheet.tsx`, `components/check-in-control.tsx`; auto-open on `?checkin=1`).
- Core fields: sleep duration, energy, meal timing, caffeine used. Additional fields expand: sleep quality, meal status, caffeine mg, stress, hydration feeling, soreness, notes, tags.
- Any field or the entire check-in can be skipped and added/edited later; context attaches to the started workout. Retrospective entries are labelled.
- Check-ins are never duplicated: one check-in per workout (unique index), updated in place (`lib/context/check-ins.ts`, `tests/check-ins.test.ts`).

### Active workout — Implemented

- Exercises show planned sets, targets and **previous comparable values** as a read-only "Last time" reference from completed working sets of the latest earlier comparable session (`lib/analytics/reference.ts`, `components/active-workout.tsx`; unit tests in `tests/analytics.test.ts`).
- Metric-specific inputs for all seven exercise metric types (`lib/workouts/validation.ts`, `components/active-workout.tsx`, `tests/workouts.test.ts` "validates metrics"), plus optional RPE, set type (warm-up/normal/drop/failure), note and exercise note.
- Mark sets complete; add/delete/reorder sets and exercises; replace/change exercise; optional sticky rest timer with extension/restart/skip controls. Previous values can be applied only to wholly blank incomplete sets; typed and completed results are preserved (`components/active-workout.tsx`, `components/rest-timer.tsx`, mobile E2E).
- Autosave after each change with optimistic versioning, idempotent mutation ids and conflict handling; interrupted sessions resume without duplication; device-local draft recovery (`components/active-workout.tsx`, `lib/workouts/local-draft.ts`, `tests/workouts.test.ts`, `tests/local-draft.test.ts`).
- Finish requires explicit confirmation and shows summary/timestamps; abandon/delete require confirmation; completed workouts can be edited and derived analytics recompute (`lib/workouts/service.ts`, `tests/workouts.test.ts`, `tests/history.test.ts`).

### Review and discovery — Implemented

- Completed workout detail includes "Compared with previous session" per exercise: previous date/session link, estimated 1RM delta, working-set volume delta and working-set count delta, with honest first-session and unsupported-metric labels (`lib/analytics/comparison.ts`, `components/previous-session-comparison.tsx`, `app/(app)/workouts/[id]/page.tsx`; tests in `tests/analytics.test.ts`).
- Personal records, progress charts and training calendar (`/progress`, `/history`).
- Progress lets users select exercise and **date range** (all time, 30/90/180/365 days) for charts and session table, and select context factor/outcome with optional routine, logged-position, rep-range and RPE filters (`lib/analytics/ranges.ts`, `lib/analytics/context.ts`, `app/(app)/progress/page.tsx`).
- Progress also shows catalog-mapped primary/secondary muscle-group set exposure for 12 Monday-based weeks. It excludes incomplete, warm-up, drop/failure and abandoned records, and reports unmapped working sets separately (`lib/analytics/muscle-exposure.ts`, `docs/training-analytics.md`).
- The Today page can compare current-week completed sessions with an optional 1–14 session target chosen by the user. It is not prescribed, and no readiness score or automatic adjustment is produced (`lib/goals/weekly-session.ts`, `docs/training-goals.md`).
- Explorer shows sample counts, medians/IQR or descriptive differences, excluded/missing counts, source rows/links, filters and caveats.
- Observational experiments can be saved and tracked from the Progress page and Experiments tab.

### Experiment — Implemented

- Create with question, factor/categories, exercise, outcome, filters, target observations and date window.
- Naturally occurring completed sessions only; no prescribed exposures or unsafe recommendations.
- Results show included/excluded observations, group sizes and exploratory/descriptive labels.
- Archive, restore and repeat; criteria edits create versioned snapshots and recompute membership; title/question edits keep the current version (`lib/experiments/`, `tests/experiments.test.ts`).

## 4. Information architecture — Implemented

- Today, Train, History, Progress, Experiments tabs; Settings accessible from the profile area; public landing and demo routes.
- Mobile bottom navigation and desktop sidebar (`app/(app)/layout.tsx`, `components/app-nav.tsx`; responsive audit and E2E overflow checks).
- Dark default and light theme via `prefers-color-scheme` tokens in `app/globals.css`.

The Progress page also includes 12-week muscle-group set exposure from existing
catalog metadata, while Today can show an optional self-set weekly session goal.
Neither feature creates a readiness score or changes a user's routine. See
`docs/training-analytics.md` and `docs/training-goals.md`.
- Charts have accessible table alternatives and labelled headings (`app/(app)/progress/page.tsx`, `components/progress-chart.tsx`).

## 5. Exercise library and workout logging — Implemented

- Exercise catalog with built-in exercises (stable ids, aliases, equipment, muscle metadata, metric, convention) and private custom exercises (`lib/db/schema.ts`, `lib/exercises/`, `app/(app)/exercises/page.tsx`). Built-in metadata is original/project-authored; see license note.
- All seven metric types exist in schema, validation, UI inputs and formatters: load, reps, weighted bodyweight, assisted bodyweight, duration, distance + duration, distance + load (`lib/types.ts`, `lib/workouts/metrics.ts`, `lib/workouts/format.ts`, `lib/workouts/validation.ts`).
- Explicit load convention (`total`, `per_side`, `per_dumbbell`) stored with snapshots; comparable key includes metric and convention so unknown conventions are never compared automatically (`lib/analytics/engine.ts`).
- Set fields: index, type, target/actual reps, target/actual load, RPE, duration/distance, completion timestamp, note. Base units are kg/meters/seconds; inputs convert from the user's display units.
- Nonnegative validation, explicit zero load preserved, blank stays unknown (`tests/workouts.test.ts`, `tests/check-ins.test.ts`, `tests/demo.test.js`).
- Previous values are read-only references until logged; unfinished sets are reviewable but excluded from completed analytics; rest timer is an optional aid.
- Routine fields: title, description, optional folder, ordered exercises, target sets, rest interval and rep range (plus optional planned load/RPE).

## 6. Training context — Implemented (pairing flow not applicable)

- All optional fields from the table are stored: `checkInAt`/`capturedAt`, sleep hours/quality, energy, meal timing minutes, meal status, caffeine used/mg, stress, hydration feeling, soreness, notes with length limit, tags (`lib/db/schema.ts`, `lib/context/check-ins.ts`, `components/check-in-control.tsx`).
- Derived automatic fields: workout local start, duration, exercise position, days since previous workout, routine id are computed in analytics/context rather than duplicated in check-in rows.
- UTC timestamps plus captured IANA timezone; analytics date grouping uses the captured timezone (`lib/analytics/dates.ts`, `tests/analytics.test.ts`).
- Unknown (`null`) stays distinct from zero/false throughout validation, storage, explorer grouping and experiments.
- Fast check-in defaults and expansion are implemented; the <10s median target has not been measured with testers.
- One check-in per workout enforced by unique index and upsert semantics; append/attach only to the owned workout. Standalone creation/pairing/manual link/unlink is not applicable because there is no API/UI that creates an unpaired check-in (see summary).

## 7. Analytics engine — Implemented with noted partial metrics

### Standard metrics

- Session count and weekly training frequency: implemented (`weeklyFrequency`, Progress chart/table).
- Personal records by exercise, metric and load convention: implemented (`computePersonalRecords`, PR cards; comparable flag and notes when convention is unknown).
- Best comparable working set by load/reps/duration/distance: implemented (`bestWorkingSet`, `bestSetPrimaryValue`).
- Epley estimated 1RM for weighted working sets with 2–10 reps (1 rep = observed load): implemented, excludes warm-ups/drop/failure/incomplete/unknown convention and reports unsupported metrics (`lib/analytics/metrics.js` reused, `tests/demo.test.js`, `tests/analytics.test.ts`).
- Working-set volume load only where meaningful (load × reps on comparable weighted working sets): implemented, null with unsupported reason otherwise.
- Working-set count: implemented in progress table, PR cards and previous-session comparison.
- Repetition performance at the same recorded load and session-duration trend: implemented
  (`lib/analytics/insights.ts`, `components/analytics-sections.tsx`; completed sessions only,
  exact-load grouping, sample tiers visible).
- Personal trend and consistency: trend charts, weekly frequency, active weeks and streaks
  with explicit definitions and traceable insights implemented; no fake readiness/physiology
  scores.

### Context explorer — Implemented

- Factors: sleep duration/quality, energy, meal timing/status, caffeine presence, stress, soreness, workout local time, logged exercise position, days since previous workout, plus user tags/custom labels where supported (`lib/analytics/context.ts`, tested in `tests/analytics.test.ts`).
- Results include median/IQR, descriptive differences with denominators, n per group, missing/excluded counts, dates, filters and confounder caveats; defaults to within-exercise comparison.
- Filters: routine, logged position, rep range, RPE range; equipment/convention are isolated by comparable exercise keys.
- Sample-size policy: `<3` insufficient, `3–7` exploratory, `8+` descriptive comparison; stated as UX defaults, not evidence or guarantees.
- Missing check-ins stay unknown; unknown values are excluded from factor groups rather than inferred; automated comparisons are labelled exploratory.
- No causal/health claims; position factor copy notes logged position is the recorded order, not necessarily physical performance order.

### Personal experiments — Implemented

- Question, factor/categories, exercise, outcome, target observations, date range/window and filters.
- Criteria versioning, registration timestamps and changes; retrospective vs prospective vs overlapping windows labelled (`lib/experiments/evaluation.ts`, `app/(app)/experiments/[id]/page.tsx`, `tests/experiments.test.ts`).
- Naturally occurring observations from completed workouts/check-ins with traceable inclusion/exclusion reasons and criteria version.
- Distribution/median difference comparisons, included/excluded examples, missingness, limitations and no causal claims (matches the first-vs-fourth exercise example style).

## 8. Proposed stack — Implemented with deliverable caveats

- Next.js App Router, React 19, TypeScript strict, Tailwind CSS v4, accessible custom UI primitives with Recharts charts: implemented. shadcn/ui is not used as a dependency; equivalent primitives live in `components/ui/`.
- PostgreSQL with Drizzle ORM and versioned SQL migrations (`drizzle/`): implemented; PGlite is the zero-infrastructure local/test driver with the same dialect.
- Zod is used for validation and Better Auth for authentication: implemented.
- PWA manifest (`app/manifest.ts`) and a minimal service worker (`public/sw.js`, registered in production by `components/service-worker-register.tsx`): implemented for MVP scope. The worker uses network-first navigations with an `/offline` fallback and cache-first immutable assets; it never caches API responses or authenticated HTML. Persistent draft autosave and recoverable network errors are implemented; a full offline write queue is P1/deferred.
- Vitest unit/integration and Playwright E2E; ESLint; CI: Vitest, Playwright and ESLint are implemented. No CI workflow file is committed; a deployment pipeline should run `npm run lint`, `npm run typecheck`, `npm test` and `npm run test:e2e`.
- Docker Compose self-hosting (`Dockerfile`, `.dockerignore`, `compose.yaml`, `docs/self-hosting.md`): provided; not runtime-verified with Docker on this machine. Public HTTPS demo deployment is not done. Secrets stay in `.env`/environment and `.env.example` is placeholder-only.
- Provider-agnostic import adapter interface: deferred (future). Internal workouts are the primary source.
- License: not selected (pending approval); spec proposes MIT.

Module layout follows the spec with small differences: auth lives in `lib/auth.ts` + `lib/auth/session.ts`; DB schema in `lib/db/`; tests in `tests/` and `e2e/`; `fixtures/` contains synthetic workouts only; `lib/imports/` is deferred.

## 9. Logical data model — Implemented

| Spec entity | Implementation |
| --- | --- |
| User | `users` (Better Auth) + timezone/units and nullable weekly session goal |
| ExerciseTemplate | `exercises` (ownerId null for built-in, archivedAt, metric, convention, aliases/equipment/muscles) |
| Routine / RoutineExercise / RoutineSet | `routines` (folder, archivedAt), `routine_exercises` (position, restSeconds), `routine_sets` (target reps/load/RPE/duration/distance) |
| Workout | `workouts` (`sourceRoutineId`, `planSnapshot`, timestamps, status, optimistic `version`, `lastMutationId`, user/timezone) |
| WorkoutExercise / WorkoutSet | `workout_exercises` (template id, loggedPosition, snapshot facts, notes), `workout_sets` (actual/target metrics, set type, completion, note) |
| CheckIn | `check_ins` (unique per workout, nullable workoutId schema support, capturedAt, context fields, retrospective flag) |
| Experiment / Observation / Criteria version | `experiments`, `experiment_versions`, `experiment_observations` (inclusion/exclusion, criteriaVersion) |
| Consent | `consents` (purpose, version, grantedAt, withdrawnAt) |

Constraints and indexes: foreign keys, per-owner scoping, unique constraints for one active workout per user and one check-in per workout, unique `(workout_id, last_mutation_id)` style idempotency, indexes on user/time, workout and template ids. Account deletion cascades auth and owned application rows (`tests/db.test.ts`, `tests/privacy.test.ts`). Routine edits and exercise archival never rewrite recorded snapshots.

## 10. Internal API — Implemented with deliberate deviations

| Spec (conceptual) | Actual | Notes |
| --- | --- | --- |
| Auth sign-in/sign-up/sign-out/session | `/api/auth/[...all]` + server actions/pages | Better Auth handlers. |
| `GET/POST /api/exercises`; `PATCH /api/exercises/:id` | Server actions + pages | Custom exercise creation/archival and catalog search are server-rendered/actions rather than JSON routes; no public JSON CRUD API. |
| `GET/POST /api/routines`; `GET/PATCH/DELETE /api/routines/:id` | Server actions + pages | Same rationale; ownership enforced in `lib/routines/service.ts`. |
| `GET/POST /api/workouts`; `GET/PATCH/DELETE /api/workouts/:id` | `GET/PATCH/DELETE /api/workouts/[id]`, pages/actions for list/start | Implemented. |
| `POST /api/workouts/:id/finish`; `POST /api/workouts/:id/abandon` | Same + `/edit` | Implemented. |
| `POST /api/check-ins`; `PATCH/DELETE /api/check-ins/:id`; `POST /api/check-ins/:id/link` | `PUT/DELETE /api/workouts/[id]/check-in`, plus server actions | Check-ins always belong to a workout; no standalone link endpoint (see summary). |
| `GET /api/progress`; `GET /api/insights` | Server-rendered `/progress` | Pure analytics helpers are reusable but no JSON endpoints are exposed. |
| `GET/POST /api/experiments`; `GET/PATCH/DELETE /api/experiments/:id` | Implemented + `/api/experiments/[id]/results` | Same-origin checks and ownership enforced. |
| `POST /api/privacy/export`; `DELETE /api/account` | `GET /api/export?format=json|csv...`; account deletion via Better Auth + Settings confirmation | Export is GET with attachment/no-store; deletion requires password + typed confirmation. |

Security requirements: every private route checks the server-side session and owner filters; state-changing API requests validate same origin (`lib/http.ts`, tested); API responses use `no-store`; Better Auth production rate limits protect `/sign-in/email` and `/sign-up/email` (in-memory per process); optimistic versioning and idempotent mutation ids prevent silent overwrites.

## 11. Privacy and security — Implemented with operational caveats

- Optional context is optional and explained; consent is recorded when a check-in is saved with a visible notice, can be withdrawn/granted in Settings, and history is preserved. Core tracking works without consent/context.
- User-isolated rows across repositories and API routes; owner validation tests cover cross-user access for workouts, check-ins, routines, experiments, exports and deletion.
- Auth cookies are secure HttpOnly/SameSite via Better Auth; production requires HTTPS termination (see self-hosting docs); secrets are read from environment and excluded from Git/bundles. No sensitive values are logged.
- Inputs are validated with Zod/domain validators; redirects stay within app routes.
- No sale, ads, cross-user benchmarking, public sharing, external model training, or required body measurements.
- Public demo uses synthetic records only and reads no user data.
- Export (versioned JSON `schemaVersion: "1"` and CSV datasets for workouts, check-ins, experiments, consents), independent check-in deletion, workout deletion and account deletion with cascade are implemented and tested (`tests/privacy.test.ts`, `tests/history.test.ts`).
- Retention/backup policy is documented operationally in `docs/self-hosting.md`; legal/hosting-region confirmation before real-user onboarding remains a human task (spec section 11), not code.

## 12. Acceptance tests — Evidence

| Acceptance item | Status | Evidence |
| --- | --- | --- |
| Create account, routine, start workout, skip/complete check-in, log sets, resume after refresh, finish, review | Verified | `e2e/replab.spec.ts` journey; `tests/workouts.test.ts`, `tests/check-ins.test.ts`. |
| Empty session, invalid metrics, different metric types, custom exercises, kg/lb conversion, historical snapshots | Mostly verified | Unit/integration coverage in `tests/workouts.test.ts` (empty session, invalid completed sets, all metrics), `tests/routines.test.ts` (custom exercises, snapshots/archival), `tests/analytics.test.ts` (conventions/metrics); kg/lb conversion lives in `lib/workouts/format.ts` and display helpers. Explicit E2E for empty session/lb not added; unit coverage is the evidence. |
| Autosave retry, concurrency/version conflict, duplicated request, interrupted workout | Verified | `tests/workouts.test.ts` (stale version conflict, mutation retry idempotency), `tests/local-draft.test.ts`, E2E offline draft failure/reload/retry. |
| Unknown vs zero context, partial check-in, ambiguous matching review, manual unlink, retrospective labels | Partial / N/A | Unknown vs zero, partial check-ins and retrospective labels tested in `tests/check-ins.test.ts` and E2E. Ambiguous matching/manual unlink are not applicable until standalone check-ins exist (see summary). |
| Analytics unit tests for e1RM, volume, warmups, unsupported metrics, n, missingness, grouping, dates, timezone | Verified | `tests/demo.test.js` (5 guardrail tests), `tests/analytics.test.ts` (including new comparison, ranges and previous-reference tests). |
| Experiment criteria versioned, inclusion/exclusion traceable, honest small-sample result | Verified | `tests/experiments.test.ts`, E2E experiment checks. |
| User A cannot see/edit/link/export/delete user B's records | Verified | `tests/db.test.ts`, `tests/routines.test.ts`, `tests/workouts.test.ts`, `tests/check-ins.test.ts`, `tests/history.test.ts`, `tests/experiments.test.ts`, `tests/privacy.test.ts`. |
| Demo without credentials, synthetic data only | Verified | `/demo` route, `lib/analytics/sample.ts`, `fixtures/workouts.js`, E2E public route overflow check. |
| Mobile check-in, keyboard navigation, loading/empty/error states, readable charts | Verified | E2E skip link + 320/768 overflow checks, responsive audit at 320/390/768/1024/1440px, chart table alternatives, empty states. |
| M10 gym-ready mobile logging: apply previous values, rest controls, navigation, offline retry and finish safety | Verified | `e2e/replab.spec.ts` full training journey at 320px covers safe previous-value apply, active rest timer +30s, workout navigation/finish, and existing offline draft recovery/retry. |
| Local multisource import, null semantics, joined timeline, exercise metrics and relationship explorer | Verified | `tests/multisource.test.ts`; synthetic fixture `fixtures/multisource-sample.json`; browser test exercises dashboard and 320px layout. Private-data reconciliation uses `npm run analytics:local` and never runs in CI. |
| Export/deletion tested; no secrets or sensitive data in Git/logs | Verified | `tests/privacy.test.ts`, E2E JSON/CSV secret assertions + account deletion; `.env*` ignored, `.env.example` placeholders. |
| Public repo contains license, demo, setup, testing and deployment docs | Partial | Demo/setup/testing/deployment docs present; license intentionally pending approval. |

## 13. Implementation roadmap — Historical

`docs/roadmap.md` records milestones M0–M6b and this verification pass. Dates in
`docs/spec.md` are planning estimates, not tracked actuals.

## 14. Decisions to validate — Still open

- Product name/trademark availability.
- Web/PWA-first direction: implemented as a responsive Next.js app with manifest and minimal service worker; full offline-first is deferred.
- Which core fields testers log consistently and whether the core check-in median is under 10 seconds: requires tester sessions.
- Starter library size and metadata license; open-source license selection (do not assume MIT without approval).
- Deployment platform, auth instance/rate-limit storage, hosting region and retention/legal policy.
- Post-MVP priority: offline queue, session-duration/consistency trends, more comparison filters, import adapters.

## Re-verification checklist

Run before release:

```sh
npm run lint
npm run typecheck
npm test
npm run test:e2e
```

Latest recorded run (2026-12-20): lint and typecheck clean; 129 Vitest tests passed;
6 Playwright tests passed against a production build; `npm run build` succeeded.
`npm run analytics:local` reconciled the private local file to its internal record
counts; the private file is Git-ignored and is not a test input.
