# RepLab | Product & Engineering Specification

**Version:** 0.2 (implementation direction)  
**Date:** 2026-12-21  
**Status:** evolving; Hevy connection and synchronization are the current top priority

## 1. Product definition

RepLab is a mobile-first personal training analytics platform connected primarily to Hevy, while remaining a functional standalone strength-training tracker. Users can connect their own Hevy account to bring workout history into private performance analytics, add RepLab-owned context, and use standalone routines and workout logging whenever they want.

**Pitch:** Track your training. Understand your performance.

Core differentiator: workout logs tell people what they lifted. RepLab connects actual performance to context (sleep, energy, timing, meals, perceived stress, equipment, recovery context, exercise order) and helps users explore their own observations with transparent methods.

Primary audience: regular strength-training lifters who want to understand their progress. Beginners should also be able to start recording sessions immediately. RepLab is not a medical diagnostic tool; it does not prescribe unsafe interventions, present correlation as causation, or require sensitive context data.

## 2. Scope and priorities

| Priority | Release | Capabilities |
| --- | --- | --- |
| P0 | Functional MVP | Hevy read-only connection and sync, account, exercise library, standalone workout logger, routines, history, fast check-in, performance analytics, experiments, demo, export/deletion |
| P1 | Polished release | Offline-first logging, weekly reports, more comparisons, richer routine editor, accessible charts, performance testing |
| P2 | Future | Wearable data integrations, programmable progression rules, optional requested AI explanations |

No AI dependency in the MVP. Computations are deterministic and testable. AI should be useful and optional, not fundamental to recording workouts. No paid infrastructure dependency for local development.

## 3. User flows

### Onboarding

1. Landing page communicates concrete value.
2. Try demo (synthetic data) or create account/sign in.
3. Choose units (kg/lb), timezone and optional training goals.
4. Choose a starter routine, build your own, or start empty workout.
5. Offer optional context fields and explain their purpose; obtain appropriate explicit consent for health-related data before collection.
6. No historical data required to get started. Empty states guide users without fake scores.
7. Offer a Hevy connection early so users can import their own complete workout history
   instead of manually entering past sessions; standalone tracking remains available.

### Workout planning

1. Create, duplicate, edit or archive routines; name and optionally group them.
2. Search exercise catalog or create custom exercise.
3. Order exercises, specify working-set count and target rep range, optional planned load/RPE and rest time.
4. Preview; changes to routines must not mutate completed workouts.
5. Start from any routine or blank workout. Starting produces a historical snapshot of the plan.

### Before training

1. Tap Start workout; optional check-in appears in a bottom sheet.
2. Core fields: sleep duration, energy, meal timing and caffeine used. More fields available behind an expansion.
3. Skip any field or entire check-in; edit later. Context is attached to the newly started workout.
4. Record the session normally; no duplicate tracker or separate form required.

### Active workout

1. View exercises, planned sets and previous comparable values.
2. Log weight and reps (or exercise-specific metric); optionally RPE, set type and note.
3. Mark sets complete, add/delete/reorder planned sets/exercises, change exercise, and use optional rest timer.
4. Autosave after each change. Recover interrupted sessions without duplication.
5. Finish confirms session summary and timestamps. Abandon/delete requires explicit confirmation. Edits are allowed later with derived metrics recomputed.

### Review and discovery

1. Review completed workout; compare with previous relevant session.
2. Browse personal records, progress charts and training calendar.
3. Select an exercise, date range, context factor and outcome; optionally filter routine, logged position, rep range and RPE.
4. Inspect comparison, sample counts, distributions and caveats, and underlying source workouts.
5. Save an observational experiment and track subsequent workouts.

### Experiment

1. Define question, factor categories, exercise, outcome, filters and target observation count.
2. Track naturally occurring sessions. Do not prescribe unsafe sleep, nutrition, caffeine or exercise exposures.
3. Show included/excluded observations, group sizes and results.
4. Archive or repeat with new criteria. Changes are versioned.

## 4. Information architecture

- Today: start/resume workout, latest session, check-in and useful next action.
- Train: active workout screen; routine library and routine editor.
- History: calendar/list, workout detail, search, editing.
- Progress: overview, exercise-specific charts, PRs and context explorer.
- Experiments: create, track observations, compare results, archive.
- Settings: profile, units, timezone, privacy/consent, export and account deletion.
- Integrations: Hevy connection, sync progress, imported resource counts, last-sync/error
  state, manual sync, disconnection and provider-data deletion.
- Public landing/demo: no account required, entirely synthetic dataset.

Mobile bottom navigation: Today, Train, History, Progress, Experiments, with Settings accessible from profile. Desktop sidebar. Dark and light themes, accessible charts and table alternatives. Active workout UI optimized for one-hand use and fast entry. Distinct original visual identity.

## 5. Exercise library and workout logging

Exercise schema:

- Name, aliases, exercise type, equipment, primary and secondary muscle groups, optional instructions.
- Built-in catalog of common movements with original or appropriately licensed metadata. Custom exercises private by default.
- Stable IDs; do not merge variants by fuzzy name.
- Exercise metric type: weight + reps, bodyweight reps, weighted bodyweight, assisted bodyweight, duration, distance + duration, or distance + external load.
- Explicit load convention (total, per side, per dumbbell) and units; store base kg/meters/seconds, preserve recorded convention. Unknown legacy convention cannot be compared automatically.

Set fields:

- Set index, type (warm-up, normal, drop, failure), target/actual reps, target/actual load, RPE optional, duration/distance optional, completion timestamp, note optional.
- Numeric inputs nonnegative where appropriate; support 0 external weight, no accidental empty-to-zero conversion. Validate by exercise type.
- Previous values are read-only references and are not treated as actual results until entered/completed.
- Completed workout metrics only count completed valid sets. Allow unfinished sets to be reviewed before finishing.
- Rest timer is an optional UI aid, not a medical prescription.

Routine: title, description, folder optional, ordered exercises, target sets, optional rest interval, and rep range.

Workout: title, source routine ID nullable, routine snapshot, start/end timestamps, status, ordered exercises, actual sets, optional context/check-in.

## 6. Training context

All fields optional; unknown differs from zero or a negative response. Store timestamps in UTC and capture IANA timezone at logging.

| Field | Type | Source |
| --- | --- | --- |
| checkInAt | timestamp | automatic |
| sleepHours | nullable number, hours | manual |
| sleepQuality | nullable ordinal 1-5 | manual |
| energy | nullable ordinal 1-5 | manual |
| mealTimingMinutes | nullable nonnegative number or interval bucket | manual |
| mealStatus | nullable categorical (not eaten / light / regular / large / prefer not to say) | manual |
| caffeineUsed | nullable boolean | manual |
| caffeineMg | nullable nonnegative number, if known | manual |
| stress | nullable ordinal 1-5 | manual |
| hydrationFeeling | nullable ordinal 1-5, subjective | manual |
| soreness | nullable ordinal 1-5, subjective | manual |
| notes | nullable text, length limit | manual, private |
| tags | optional user-defined labels | manual |
| workoutLocalStart | timestamp-derived local time | automatic |
| workoutDuration | end - start | automatic |
| exercisePosition | logged exercise index | automatic |
| daysSincePreviousWorkout | derived duration | automatic |
| routineId | nullable | automatic |

Fast check-in default: sleep duration, energy, meal timing, caffeine used. Expand to additional items. Target median core check-in completion under 10 seconds, to be measured with testers. No required calorie tracking, dietary targets or body measurements.

Each workout has at most one check-in. If check-in was added independently of workout creation, offer pairing to a plausible unpaired workout within a proposed six-hour pre-start window; uncertain matches require review. Manual link/unlink and retroactive entries allowed and clearly marked. A check-in is never automatically duplicated across workouts.

## 7. Analytics engine

### Standard metrics

- Session count and training frequency.
- Personal records by exercise and comparable load convention.
- Best comparable working set by load/reps.
- Estimated 1RM: Epley (load * (1 + reps / 30)) for comparable weighted working sets with 2-10 reps; 1 rep = observed weight. Not measured 1RM.
- Working-set volume load: sum(weight_kg * reps), only where meaningful.
- Repetition performance at similar loads, working-set count, session duration.
- Personal trend and consistency; avoid fake physiology/readiness scores.

Exclude warmups from strength analyses. Explicitly classify drop/failure and assisted/bodyweight exercises. Initially compute e1RM for comparable weighted movements only. Report unsupported metrics rather than assuming them. One summarized outcome per exercise per workout. Never inflate sample size by treating sets from one session as independent.

### Context explorer

- Context factors: sleep duration/quality, energy, meal timing/status, caffeine presence, stress, subjective soreness, workout time, exercise order, days since previous workout, and custom labels where useful.
- Compare outcome across explicitly selected categories; report median, IQR when meaningful, difference in kg/reps or percentage with denominator, n per group, missing/excluded rows, dates and filters.
- Default to within-exercise comparison; allow narrower routine, logged position, rep range, equipment/load convention and RPE filters.
- Explain confounders: performance trends across months, different routines, muscle fatigue and equipment, self-reported context. Do not infer causation or actual physical exercise order from a reordered log.
- MVP: descriptive statistics; no fake statistical confidence or health claims. P1 may introduce paired nearby-session analyses or uncertainty estimates with documented assumptions.
- Suggested product policy: fewer than 3 valid observations per group = insufficient; 3-7 = exploratory; 8+ = descriptive comparison with limitations. These are UX defaults, not evidence thresholds or guarantees.
- Missing check-ins remain unknown; do not infer no caffeine, fasting or adequate sleep. Avoid automatically mining many combinations; automated results marked exploratory.

### Personal experiments

- Define a question, factor categories, exercise, outcome, target observations, date range and matching criteria.
- Store criteria version, registration timestamp and changes; distinguish retrospective from prospective studies.
- Collect naturally occurring observations from completed workouts and check-ins, with traceable inclusions/exclusions.
- Compare distributions and median differences; show examples, missingness and limitations.
- No claims of causal effects, guaranteed PRs, medical diagnoses, or recommendations to undertake potentially harmful exposures.

Synthetic example: Bench press as first vs fourth exercise, median estimated 1RM 110 vs 104 kg, n=10 vs n=9. Observed difference +6 kg; not proof that changing exercise order will cause the difference.

## 8. Proposed stack

- Next.js App Router, React, TypeScript, Tailwind CSS, shadcn/ui, Recharts or equivalent.
- PostgreSQL with Drizzle ORM and versioned SQL migrations.
- Zod for server and client input validation; a maintained authentication library.
- PWA manifest and service worker. For MVP, persistent draft autosave plus recoverable network errors; full offline write queue and conflict handling P1.
- Vitest unit/integration and Playwright E2E; ESLint, formatting, CI.
- Docker Compose for self-hosting; public HTTPS demo, secrets outside Git.
- Hevy is the primary external workout source; imported workout facts remain read-only,
  are identified by provider IDs, and never overwrite RepLab-owned context. Standalone
  workouts remain fully supported.
- License: proposed MIT, confirm before publishing.

Module layout:

```text
app/                routes, pages, API
components/         UI components
lib/workouts/       workout and routine domain
lib/exercises/      exercise catalog and metrics
lib/analytics/      pure typed analytics functions
lib/context/        check-in validation and association
lib/experiments/    criteria and observation membership
lib/auth/           sessions and access control
lib/imports/        future provider-agnostic adapters
db/                 schema, migrations
fixtures/           synthetic data only
tests/              unit, integration, e2e
docs/               requirements and architecture
```

## 9. Logical data model

| Entity | Important fields |
| --- | --- |
| User | id, email/auth identifier, timezone, units, createdAt |
| ExerciseTemplate | id, ownerId nullable for public catalog, title, type, loadConvention, muscle/equipment, archivedAt |
| Routine | id, userId, title, description, folderId nullable, updatedAt, archivedAt |
| RoutineExercise | id, routineId, exerciseTemplateId, position, restSeconds |
| RoutineSet | id, routineExerciseId, setIndex, setType, target reps/load/RPE/duration/distance |
| Workout | id, userId, sourceRoutineId nullable, title, planSnapshot, startAt, endAt, timezone, status, version |
| WorkoutExercise | id, workoutId, templateId, loggedPosition, notes |
| WorkoutSet | id, workoutExerciseId, setIndex, setType, actual/target metrics, completedAt, note |
| CheckIn | id, userId, workoutId nullable unique per owner, capturedAt, context fields, retrospective flag |
| Experiment | id, userId, title, factor, categories, outcome, filters, registrationVersion, start/end, targetN, status |
| ExperimentObservation | experimentId, workoutId, inclusion/exclusion, criteriaVersion |
| Consent | userId, purpose, version, grantedAt, withdrawnAt nullable |

Foreign keys, owner validation on every private operation, unique constraints on session/client IDs for idempotent autosave, indexes on user/time, workout and template IDs. Account deletion cascades user-linked records. Routine edits do not affect past sessions; catalog changes preserve meaning of recorded historical metrics.

## 10. Internal API (conceptual)

- Auth: sign-in/sign-up/sign-out and session.
- GET/POST /api/exercises; PATCH /api/exercises/:id
- GET/POST /api/routines; GET/PATCH/DELETE /api/routines/:id
- GET/POST /api/workouts; GET/PATCH/DELETE /api/workouts/:id
- POST /api/workouts/:id/finish; POST /api/workouts/:id/abandon
- POST /api/check-ins; PATCH/DELETE /api/check-ins/:id; POST /api/check-ins/:id/link
- GET /api/progress; GET /api/insights?exercise=...&factor=...
- GET/POST /api/experiments; GET/PATCH/DELETE /api/experiments/:id
- GET /api/experiments/:id/results
- POST /api/privacy/export; DELETE /api/account

Authentication/ownership for every private route; CSRF protections, private cache headers, rate limits, validation. Use optimistic versioning/idempotency for autosave conflicts rather than silently overwriting unsynced data.

## 11. Privacy and security

- Optional context data may be sensitive, including sleep, stress and nutrition. Explain purpose, obtain explicit consent where required, allow withdrawal/deletion and keep core tracking available without context.
- User-isolated rows, least-privilege app credentials, HTTPS, secure HttpOnly SameSite cookies, no sensitive log values; validate inputs and redirects.
- No sale, targeted ads, cross-user benchmarking, default public sharing, external model training or unnecessary body-measurement collection.
- Public demo contains fictitious records only and does not expose production user data.
- Support export (versioned JSON/CSV) and independent check-in deletion, account deletion, and clear backup/retention policy.
- Keep secrets out of repos, browser bundles and telemetry. Test isolation, session handling and deletion.
- Store Hevy credentials encrypted server-side. Personal API keys are limited to the
  account that generated them. OAuth read scopes and webhook HMAC verification are
  required; OAuth workout mirroring remains disabled until Hevy approval is recorded.
- Hevy remains the source of truth for imported workout facts. RepLab owns context,
  experiments and analytics; sync must preserve locally recorded context.
- Confirm hosting region, processors, legal requirements and precise retention before onboarding real users.

## 12. Acceptance tests

- [ ] Create account, create routine, start workout, skip or complete check-in, log sets, resume after refresh, finish, review.
- [ ] Empty session, invalid metrics, different exercise metric types, custom exercises, kg/lb conversion, historical snapshot preservation.
- [ ] Autosave retry, concurrency/version conflict, duplicated request, interrupted workout.
- [ ] Unknown vs zero context, partial check-in, ambiguous matching review, manual unlink, retrospective labels.
- [ ] Analytics unit tests for e1RM, volume, warmups, unsupported metrics, n, missingness, grouping, dates and timezone.
- [ ] Experiment criteria versioned, inclusion/exclusion traceable, honest small-sample result.
- [ ] User A cannot see, edit, link, export or delete user B's records.
- [ ] Demo without credentials, synthetic data only.
- [ ] Mobile check-in, keyboard navigation, loading/empty/error states, readable charts.
- [ ] Export/deletion tested; no secrets or sensitive data in Git/logs.
- [ ] Hevy authentication, complete paginated sync, incremental update/delete handling,
  source ownership, context preservation, disconnection and imported-data deletion tested.
- [ ] OAuth mirroring remains approval-gated and API-key use is limited to the owner's
  own Hevy account.
- [ ] Public repo contains license, demo, setup, testing and deployment docs.

## 13. Implementation roadmap

Dec 17-20: finalize product scope, repository, time tracking, stack, schema, auth, exercise catalog and demo fixtures.  
Dec 21-24: routine builder, workout logger, autosave, check-in, workout history.  
Dec 25-28: progress metrics, context explorer, observational experiments, tests.  
Dec 29-31: privacy/export, deploy public demo, usability polish, README, first release.  
Jan 1-7: feedback, mobile/offline improvements, reports, better comparison filters.  
Jan 8-12: accessibility, bug fixes, privacy/security review, documentation and tester onboarding.  
Jan 13-16: stabilize and release.

Estimated development effort: 40-60 active hours for MVP, subject to scope and integration testing. Actual tracked time is not inferred from estimates.

## 14. Decisions to validate

- Product name RepLab is provisional; check availability/trademarks.
- Web/PWA first vs native mobile first? Proposed PWA for speed.
- Which core fields will testers actually log consistently?
- Can users complete the essential check-in within 10 seconds?
- Starter library size and source license.
- Deployment platform, auth library, open-source license, retention policy.
- Priority after MVP: offline-first, wearable integration, progression or deeper experiments.

This document is a proposed specification, not an implemented product. The tech stack, name, thresholds and time estimates are initial decisions for validation.

## 15. Implemented multisource analytics addendum (2026-12-20)

The local-only multisource analytics workspace is implemented at
`/local-analytics`; its importer, joining rules, statistical methods and local
setup are documented in [`multisource-analytics.md`](./multisource-analytics.md).
This adds a private, file-backed analytics path without changing the existing
RepLab JSON/CSV account importer or putting external health measurements in the
database. The acceptance evidence uses a synthetic fixture; the real private
dataset is checked locally and remains ignored by Git.

Implemented coverage includes timezone-aware daily joining, wake-date sleep
attribution, distinct step-source handling, Epley and actual-single metrics,
warm-up exclusion, missingness, descriptive comparisons and a caveated
correlation explorer with Pearson, Spearman, linear time adjustment, lags,
windows, intervals and scatterplots. It does not imply medical advice or
causation. Other future-facing items in this draft specification remain
unimplemented unless separately marked in the roadmap.
