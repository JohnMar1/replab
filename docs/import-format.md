# RepLab Import & Portable Formats

For private multisource health/training exports stored locally, see
[`multisource-analytics.md`](./multisource-analytics.md). That local viewer is
separate from the account-scoped backup importer documented here.

RepLab can export every user-owned record as a versioned JSON bundle or as
spreadsheet-friendly CSV files, and can import the JSON bundle or a generic
tracker CSV back into any account. Imports are account-scoped, previewed before
anything is saved and committed in a single database transaction.

- [RepLab JSON backup (schema version 1)](#replab-json-backup-schema-version-1)
- [Generic tracker CSV](#generic-tracker-csv)
- [Import behavior and rules](#import-behavior-and-rules)
- [Limits and privacy](#limits-and-privacy)
- [Adding another adapter](#adding-another-adapter)

## RepLab JSON backup (schema version 1)

`GET /api/export?format=json` (or **Full JSON backup** in Settings) downloads a
file named `replab-export-YYYY-MM-DD.json`. It is JSON with this envelope:

```json
{
  "app": "RepLab",
  "schemaVersion": "1",
  "exportedAt": "2026-12-18T09:30:00.000Z",
  "user": {
    "id": "...",
    "name": "Alex Lifter",
    "email": "alex@example.com",
    "timezone": "Europe/Prague",
    "units": "kg",
    "weeklySessionGoal": null,
    "createdAt": "...",
    "updatedAt": "..."
  },
  "counts": {
    "routines": 1,
    "workouts": 1,
    "checkIns": 1,
    "experiments": 1,
    "consents": 1
  },
  "routines": [],
  "workouts": [],
  "checkIns": [],
  "experiments": [],
  "consents": []
}
```

Exports never contain passwords, password hashes, session tokens, access
tokens, verification records or synthetic demo data. Every table is filtered
by the signed-in account.

### Sections

- **`routines`** — owned routines with nested exercises and target sets.
  Each routine exercise carries `id`, `exerciseId`, `position`, `restSeconds`,
  `notes`, target `sets`, plus export metadata (`exerciseName`,
  `exerciseMetric`, `loadConvention`, `exerciseEquipment`) so the exercise can
  be resolved in another account. Older files without that metadata are still
  accepted; exercises are then matched by `exerciseId` only and unresolved ones
  are skipped with a warning.
- **`workouts`** — owned workouts with `title`, `status`, `startAt`, `endAt`,
  `timezone`, optional `sourceRoutineId`, `planSnapshot` and nested
  `exercises`. Every exercise includes the immutable `snapshot` captured when
  it was logged (`name`, `equipment`, `metric`, `convention`) and nested `sets`
  with targets, actual load/reps/RPE/duration/distance, `completedAt` and notes.
  **Only `completed` workouts are imported.** `active` and `abandoned` entries
  are counted and listed as unsupported.
- **`checkIns`** — optional pre-workout context. `workoutId` links an entry to
  its workout; unpaired check-ins have `workoutId: null`. Null values mean
  unknown, never zero. Tags are an array of short strings.
- **`experiments`** and **`consents`** — included in exports for completeness
  (experiment criteria versions, observation membership and consent history)
  but **not imported** by this version. They are reported as unsupported
  sections rather than silently discarded. Imported workouts remain available
  for new experiments. Importing any check-in records optional-context consent
  for the target account, matching the normal check-in flow.
- The `user` section includes profile preferences, including the optional
  `weeklySessionGoal`. JSON imports do not overwrite the destination account's
  profile settings; review or set the target separately in Settings.

Dates are ISO 8601 timestamps with an offset or `Z`; timestamps are stored in
UTC. Export objects may contain additional fields in future revisions; the
version 1 importer ignores unknown fields and accepts missing optional fields.

## Generic tracker CSV

Any external tracker can be exported as rows where **one row is one set** and
imported through **Settings → Import data**. CSV parsing follows RFC 4180:
UTF-8 with optional BOM, comma separators, double-quoted fields, doubled quotes
inside quoted fields (`""`), and commas or newlines inside quoted fields.
CRLF and LF endings are accepted. Header names are trimmed, lowercased and
spaces/hyphens become underscores.

### Minimal example

```csv
date,time,timezone,workout_title,exercise,exercise_id,metric,convention,set_type,load_kg,reps,rpe,completed
2026-11-02,18:00,Europe/Prague,Upper A,Barbell bench press,bench,load,total,warmup,40,5,,true
2026-11-02,18:00,Europe/Prague,Upper A,Barbell bench press,bench,load,total,normal,80,5,8,true
2026-11-02,18:00,Europe/Prague,Upper A,Barbell bench press,bench,load,total,normal,82.5,5,8.5,true
2026-11-02,18:00,Europe/Prague,Upper A,Barbell row,,load,total,normal,60,8,8,true
2026-11-02,18:00,Europe/Prague,Upper A,Plank,,duration,,normal,,,8,true
```

### Columns

`date` and `exercise` are required. Every other column is optional and may be
left blank (`null`/unknown). Unknown columns are ignored with a warning.

| Column | Meaning / accepted values |
| --- | --- |
| `date` | Required. `YYYY-MM-DD` (combined with `time`, default 12:00), ISO local datetime (`YYYY-MM-DDTHH:MM[:SS]`), or an ISO timestamp with `Z`/offset. |
| `time` | Optional `HH:MM` (24-hour) used with a `YYYY-MM-DD` date. Must be blank when `date` already contains a timestamp. |
| `timezone` | Optional IANA timezone for that row. Defaults to the importing account's timezone. |
| `duration_minutes` | Optional `0–1440`; sets workout `endAt = start + duration`. |
| `workout_id` | Optional grouping key. Rows sharing it form one workout and must share date/time/title/timezone/duration. Without it, rows group by normalized `workout_title` + start instant. |
| `workout_title` | Optional title, default `Imported workout`, max 80 characters. |
| `exercise` | Required exercise name, max 120 characters. |
| `exercise_id` | Optional catalog id. Built-in ids such as `bench`, `squat` resolve directly; unknown or foreign ids fall back to `exercise` + metric + convention. |
| `metric` | `load`, `reps`, `weighted_bodyweight`, `assisted_bodyweight`, `duration`, `distance_duration`, `distance_load`. Inferred per exercise within a workout when every row leaves it blank: `load` if any row has `load_kg`, else `duration` if any row has `duration_seconds`, else `distance_duration` if any row has `distance_m`, else `reps`. This keeps an incomplete set (all values blank) aligned with its siblings' metric. Conflicting explicit metrics within one exercise are rejected. |
| `convention` | `total`, `per_side`, `per_dumbbell`. Defaults to `total` for `load`; otherwise null. |
| `equipment` | Optional free text, max 80 characters. |
| `set_type` | `warmup`, `normal`, `drop`, `failure` (default `normal`). |
| `set_index` | Optional unique nonnegative integer per exercise within a workout. Missing indices are assigned automatically; imported sets are stored densely ordered. |
| `load_kg`, `reps`, `rpe` | Actual load (0–2000), reps (whole number 0–999), and RPE (1–10). Blank stays null. |
| `duration_seconds`, `distance_m` | Actual hold duration (integer 0–86400) and distance (0–1,000,000). |
| `completed` | `true`/`false` (`1/0`, `yes/no` accepted), default `true`. A completed row must include at least one of `load_kg`, `reps`, `duration_seconds` or `distance_m`. `completed=false` leaves `completedAt` null and is excluded from completed-set analytics. |
| `completed_at` | Optional ISO timestamp. Defaults to the set's row timestamp for completed sets. |
| `rest_seconds` | Optional rest interval, integer 0–3600. |
| `notes` | Optional set note, max 300 characters. |
| `exercise_notes` | Optional exercise note, max 500 characters. |
| `sleep_hours` | Optional 0–24. |
| `sleep_quality`, `energy`, `stress`, `hydration_feeling`, `soreness` | Optional integers 1–5. |
| `meal_timing_minutes` | Optional integer 0–1440. |
| `meal_status` | `not_eaten`, `light`, `regular`, `large`, `prefer_not_to_say`. |
| `caffeine_used` | `true`/`false` (`1/0`, `yes/no` accepted), or blank for unknown. |
| `caffeine_mg` | Optional integer 0–2000; requires `caffeine_used=true`. |
| `checkin_notes` | Optional check-in note, max 1000 characters (distinct from set `notes`). |
| `checkin_tags` | Optional comma-separated tags, up to 10 tags of max 24 characters each. |

Check-in columns are optional context attached once per workout. Put them on
one row or repeat identical values on rows of the same workout; conflicting
non-empty values within one workout are rejected. When at least one check-in
column is filled, the workout's check-in is created and optional-context
consent is recorded for the account.

## Import behavior and rules

Imports are previewed first (`POST /api/import` with `mode: "preview"`) and
committed explicitly (`mode: "commit"`). Preview performs no writes. Commit
runs in one transaction; a failure rolls the whole import back and reports that
nothing was saved.

### Duplicate detection

A duplicate is skipped and counted, never overwritten:

- **Routines:** normalized title (trimmed, lowercased, whitespace collapsed) +
  exact `createdAt` timestamp.
- **Workouts:** normalized title + exact `startAt` timestamp.
- **Check-ins:** an attached check-in is not created if its workout already has
  one. Unpaired check-ins deduplicate on `capturedAt` plus sleep hours, energy,
  caffeine flag and notes.

Duplicates are checked against both the target account's existing records and
earlier entries in the same file. Duplicate routines/workouts are counted as
`duplicate` rather than `create`; run the import again after adding new records
and only the new ones are created.

### Exercise resolution

Workout exercises always carry an immutable snapshot (`name`, `equipment`,
`metric`, `convention`). For each one the importer:

1. Uses the source `exerciseId` if it resolves to a built-in exercise or a
   custom exercise owned by the importing account.
2. Otherwise looks for an accessible exercise with the same normalized name,
   metric and load convention.
3. Otherwise plans one new custom exercise owned by the importing account using
   the snapshot facts. A new exercise is created only on commit and is shared
   by matching references across the file.

Routine exercises use `exerciseId`; files from current RepLab exports also
supply exercise metadata, so custom routine exercises can be resolved or
created the same way. When an older file lacks both a resolvable id and
metadata, that routine exercise is skipped (and reported); a routine with no
resolvable exercises is skipped entirely.

Exercise names are never matched across accounts by database id. Imported
records receive new ids owned by the target account; ids from the source file
are only used to connect records within the same import. `planSnapshot`
references are remapped too: its `sourceRoutineId` points to the imported
routine when that routine is part of the file (otherwise `null`), and each
planned exercise id resolves to an exercise in the target account. No source
account record id is carried into the target account or a later export. No
source account record is read or modified during import.

### Supported records

| Section | Import behavior |
| --- | --- |
| Completed workouts, exercises and sets | Imported with original timestamps, snapshots, targets and results. |
| Routines, exercises and target sets | Imported when referenced exercises resolve or carry metadata. Archived routines stay archived. |
| Check-ins attached to imported or already-present workouts | Imported; existing check-ins on duplicate workouts are never overwritten. |
| Unpaired check-ins (`workoutId: null`) | Imported as unpaired context. |
| Active or abandoned workouts | Skipped and reported as unsupported. |
| Experiments, criteria versions and observation membership | Not imported; reported as unsupported. |
| Consent history rows | Not copied; importing check-ins records a fresh consent grant when needed. |

### Validation errors

Malformed JSON/CSV, unsupported schema versions, invalid numbers/ranges,
inconsistent rows within a workout, duplicate `set_index`, conflicting check-in
values, missing required columns and oversized files reject the whole file
before any write. Errors include a path/row and message so the file can be
corrected. Preview shows the first 20 routines/workouts; counts always cover
the whole file.

## Limits and privacy

- Maximum file size: **2 MiB** of UTF-8 text.
- Maximum imported: 200 routines, 2,500 workouts, 20,000 sets, 20,000 CSV rows.
- Validation reports stop after 50 issues (the count of additional issues is
  shown).
- Both preview and commit require a signed-in session and same-origin request.
- Import files are sent to the server for parsing and are not stored as files
  or included in logs.
- Synthetic `/demo` data is never importable from or exportable to an account.

## Adding another adapter

Adapters implement `ImportAdapter` in `lib/imports/types.ts` and are registered
in `lib/imports/registry.ts`: `detect` recognizes a file, and `parse` returns
either a normalized `ParsedImportDocument` (`routines`, `workouts`, `checkIns`,
optional `unsupported` sections and `warnings`) or structured `issues`. Add
format-specific validation in the adapter and reuse the shared import service
for exercise resolution, duplicate handling, previews, transactional commit
and reporting. Future health-platform adapters (for example Apple Health or
Health Connect exports) can map their records into the same normalized
document without changing the API or Settings UI.
