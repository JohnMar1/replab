# Local multisource analytics

The local analytics workspace joins a private daily export from Hevy, Mi Fitness
via Health Connect, Kalorické Tabulky and bodyweight measurements. It is an
observational history viewer, not a medical tool or nutrition prescription.

## Import a local file

1. Copy your export to `data/local/replab-locked-in-2026.json` (or set
   `REPLAB_LOCAL_DATASET_PATH` to an absolute path).
2. Confirm `data/local/` is ignored by Git. Never remove this ignore rule or add
   the personal file to a commit, fixture, screenshot or issue.
3. Add `REPLAB_LOCAL_ANALYTICS_ENABLED=true` to your ignored `.env.local` file.
   The signed-in page requires both the request host and `BETTER_AUTH_URL` to
   be loopback. This avoids trusting a spoofable Host header on an app configured
   for a public origin. Production refuses the configurable local file even if
   the flag is set; only the production E2E harness can opt into the exact
   checked-in synthetic fixture. Do not enable this feature in a deployed
   environment or expose the local server to the network.
4. Check its schema and reconciliation totals with:

   ```sh
   npm run analytics:local
   ```

   The CLI prints aggregate counts and metrics only; it omits exercise names and
   duplicate-record keys so routine terminal output does not expose those details.

5. Start RepLab, sign in, and open **Progress → Multisource analytics** or
   `/local-analytics`.

The JSON is read only by the authenticated server page. No upload endpoint or
database import is used. Import validation reports paths and diagnostics without
changing the source file. Duplicate workout records are identified by normalized
title and absolute start instant; unique exercise/index set rows are merged,
missing set values are filled from duplicates, and conflicting known values keep
the first value with a diagnostic. Conflicting duplicate workout end times and
durations are also reported. Duplicate sleep intervals are identified by
source id and exact interval. Suspected duplicate food rows are reported but
preserved because repeated identical foods may be real. Unspecified measurements
remain `null`, never zero.

When every food row has energy, diagnostics compare their sum with the exported
daily energy total. Differences over 1 kcal are reported as likely item rounding;
the daily source total remains authoritative and neither side is overwritten.

## Joining and provenance

- Dates are local calendar dates in the dataset's validated IANA timezone.
- Workout timestamps retain their offsets and are grouped by their local start
  date. Provenance labels come from the declared source list, with neutral
  fallback labels where the source list does not identify a provider.
- Sleep sessions are assigned to the local **wake date**. Overlapping sleep
  intervals are grouped across all source days; a session with classified stages
  takes precedence, then the longest sleep duration is retained. The source
  session and stage intervals remain visible in drill-down.
- Mi Fitness step totals are the primary daily series. The separate phone value
  is retained as a distinct source and is never added to Mi Fitness.
- Nutrition daily values and food-entry details are retained independently.
  Nutrient values are not backfilled from food rows or interpreted as complete
  intake when the export says their coverage is unknown.
- Bodyweight is shown only on measurement days. Rolling averages ignore missing
  observations; they do not interpolate.
- Missing calendar rows within the declared period are emitted as empty timeline
  days, not omitted and not populated with zeroes.

## Exercise metrics

Exercise names are matched exactly, without fuzzy merges. Warm-up sets are
excluded from working-set volume and performance calculations and remain visible
as a separate count. Normal, drop and failure sets are included as non-warmup
working sets.

- Set volume is `load_kg × reps` only where both values are present.
- Epley estimated 1RM is `load × (1 + reps / 30)` for loaded working sets with
  1–10 reps. It is an estimate, not a tested maximum, and is not calculated for
  unloaded bodyweight sets.
- Actual single is the greatest recorded load from a one-rep working
  set; no multi-rep estimate is substituted.
- Frequency is observed exercise sessions divided by the selected range's number
  of seven-day equivalents; partial first/last weeks contribute proportionally.
- Overload trends show recorded session estimates, volume and the heaviest
  loaded working set, including separate load and Epley trend lines. They do
  not claim that a change was caused by any contextual factor.

## Relationship methods and limits

Each exercise session contributes at most one outcome: its best qualifying
Epley estimate. A feature must have a known observation on a prior local date;
same-day steps, nutrition, sleep and weight are excluded because their
availability time is unknown. The lag selector is restricted to 1–7 days.

Pearson measures linear association; Spearman is Pearson correlation of average
ranks (ties receive average ranks). The time-adjusted value correlates residuals
after separately regressing feature and outcome on calendar time. This controls
only a linear time trend; it does not remove other confounding. The displayed
95% interval uses Fisher's z approximation and is unavailable below four pairs
or when the sample correlation is exactly perfect. Its usual independent-pair
assumption may be violated by repeated observations from one person, so the
interval can be optimistic.
Effect-size labels use absolute Pearson-r bands: below .10 negligible, .10–.29
small, .30–.49 moderate and .50 or above large. Labels do not imply practical
importance.

Rolling windows filter outcome dates and retain the selected lagged feature for
each in-range workout; a lookback feature can fall just before the visible start date.
Missing pairs are counted and omitted, never imputed. Samples below 30 pairs are
flagged as small; this is a caution threshold, not a significance test. Results
also warn about multiple comparisons and confounding.
No statistical significance or causal claims are produced. Correlations in
small, selected personal histories are especially unstable.

Training/rest comparisons report medians and available sample sizes only. The
dashboard's verified statements describe imported counts and session coverage;
it does not prescribe food, sleep or activity levels or make health conclusions.

## Tests and privacy

`tests/multisource.test.ts` uses an in-memory synthetic dataset for schema,
nulls, wake-date attribution, step-source separation, warm-up exclusions, Epley,
lagged correlations, warnings and duplicate dates. Browser tests always point to
`fixtures/multisource-sample.json`, which contains synthetic values only. The
private real export is intentionally not a test dependency, committed fixture
or CI input. Run the normal unit/E2E suites and `npm run analytics:local` for
local-file reconciliation.
