import type { Metadata } from "next";
import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import {
  ArrowRight,
  BarChart3,
  ChartNoAxesColumn,
  FlaskConical,
  Info,
  Trophy,
} from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import {
  ConsistencySection,
  DurationTrendSection,
  MuscleExposureSection,
  RepeatLoadSection,
} from "@/components/analytics-sections";
import { InsightsPanel } from "@/components/insights-panel";
import { PageHeader } from "@/components/page-header";
import { ProgressChart, type ProgressChartDatum } from "@/components/progress-chart";
import { buttonVariants } from "@/components/ui/button";
import {
  buildContextExplorer,
  contextFactors,
  outcomesForMetric,
  type ExplorerRow,
  type FactorId,
} from "@/lib/analytics/context";
import {
  buildExerciseProgress,
  computePersonalRecords,
  listExerciseRefs,
  weeklyFrequency,
  type MetricUnit,
} from "@/lib/analytics/engine";
import {
  buildDurationTrend,
  buildInsights,
  buildRepeatLoadRepPerformance,
  buildTrainingConsistency,
} from "@/lib/analytics/insights";
import { loadAnalyticsWorkouts } from "@/lib/analytics/repository";
import { buildMuscleExposure } from "@/lib/analytics/muscle-exposure";
import {
  PROGRESS_RANGE_OPTIONS,
  normalizeProgressRange,
  progressRangeLabel,
  progressRangeStart,
} from "@/lib/analytics/ranges";
import type { AnalyticsWorkout } from "@/lib/analytics/types";
import { requireUser } from "@/lib/auth/session";
import { mealStatusLabels } from "@/lib/context/labels";
import { getDb } from "@/lib/db";
import { hevyBodyMeasurements } from "@/lib/db/schema";
import type { Units } from "@/lib/types";
import { formatDate, formatDateTime, formatNumber, fromKg } from "@/lib/utils";
import { formatSeconds, formatSetResult } from "@/lib/workouts/format";
import { conventionLabels, metricLabels } from "@/lib/workouts/metrics";

export const metadata: Metadata = { title: "Progress" };
export const dynamic = "force-dynamic";

type SearchValue = string | string[] | undefined;

function pick(value: SearchValue): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function formatMetricValue(value: number, unit: MetricUnit, units: Units): string {
  if (unit === "kg") return `${formatNumber(fromKg(value, units), 1)} ${units}`;
  if (unit === "seconds") return formatSeconds(value);
  return `${formatNumber(value, 1)} ${unit}`;
}

function formatLoad(kg: number | null, units: Units, digits = 1): string {
  if (kg === null) return "—";
  return `${formatNumber(fromKg(kg, units), digits)} ${units}`;
}

function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

function measurementNumber(
  measurements: Record<string, number | string | null>,
  key: string,
): number | null {
  const value = measurements[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function HevyMeasurements({
  rows,
  units,
  timezone,
}: {
  rows: Array<{ date: string; measurements: Record<string, number | string | null> }>;
  units: Units;
  timezone: string;
}) {
  if (rows.length === 0) return null;
  return (
    <section className="surface-card mt-5 p-4 md:p-5" aria-labelledby="hevy-measurements-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="eyebrow">From Hevy · read-only</p>
          <h2 id="hevy-measurements-heading" className="mt-1 text-lg font-bold tracking-tight">
            Body measurements
          </h2>
          <p className="mt-1 text-xs text-muted">
            Values are shown as supplied by Hevy; blank means not recorded. This is personal tracking
            data, not a medical assessment.
          </p>
        </div>
        <Link
          href="/integrations"
          className="text-sm font-semibold text-accent underline-offset-2 hover:underline"
        >
          Manage source
        </Link>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[560px] text-left text-sm">
          <caption className="sr-only">Recent body measurements imported from Hevy</caption>
          <thead>
            <tr className="border-b border-line text-xs uppercase tracking-wider text-muted">
              <th scope="col" className="px-2 py-2 font-semibold">Date</th>
              <th scope="col" className="px-2 py-2 font-semibold">Weight</th>
              <th scope="col" className="px-2 py-2 font-semibold">Body fat</th>
              <th scope="col" className="px-2 py-2 font-semibold">Lean mass</th>
              <th scope="col" className="px-2 py-2 font-semibold">Waist</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const weight = measurementNumber(row.measurements, "weight_kg");
              const fat = measurementNumber(row.measurements, "fat_percent");
              const lean = measurementNumber(row.measurements, "lean_mass_kg");
              const waist = measurementNumber(row.measurements, "waist");
              return (
                <tr key={row.date} className="border-b border-line/60">
                  <th scope="row" className="whitespace-nowrap px-2 py-2.5 font-medium">
                    {formatDate(`${row.date}T12:00:00.000Z`, timezone)}
                  </th>
                  <td className="px-2 py-2.5 font-mono">{weight === null ? "—" : formatLoad(weight, units)}</td>
                  <td className="px-2 py-2.5 font-mono">{fat === null ? "—" : `${formatNumber(fat, 1)}%`}</td>
                  <td className="px-2 py-2.5 font-mono">{lean === null ? "—" : formatLoad(lean, units)}</td>
                  <td className="px-2 py-2.5 font-mono">{waist === null ? "—" : formatNumber(waist, 1)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function factorDetail(row: ExplorerRow, factorId: FactorId): string {
  const context = row.context;
  switch (factorId) {
    case "sleep_hours":
      return context?.sleepHours == null ? "Unknown" : `${formatNumber(context.sleepHours, 2)} h`;
    case "sleep_quality":
      return context?.sleepQuality == null ? "Unknown" : `${context.sleepQuality} / 5`;
    case "energy":
      return context?.energy == null ? "Unknown" : `${context.energy} / 5`;
    case "meal_timing":
      return context?.mealTimingMinutes == null
        ? "Unknown"
        : `${formatMinutes(context.mealTimingMinutes)} since last meal`;
    case "meal_status":
      return context?.mealStatus == null
        ? "Unknown"
        : mealStatusLabels[context.mealStatus] ?? context.mealStatus;
    case "caffeine":
      return typeof context?.caffeineUsed !== "boolean"
        ? "Unknown"
        : context.caffeineUsed
          ? "Yes"
          : "No";
    case "stress":
      return context?.stress == null ? "Unknown" : `${context.stress} / 5`;
    case "soreness":
      return context?.soreness == null ? "Unknown" : `${context.soreness} / 5`;
    case "workout_time":
      return row.workoutTimeLabel;
    case "exercise_position":
      return `Exercise #${row.exercisePosition}`;
    case "days_since_previous":
      return row.daysSincePreviousWorkout === null
        ? "Unknown"
        : `${formatNumber(row.daysSincePreviousWorkout, 1)} days`;
    default:
      return "—";
  }
}

function StatusBadge({ status }: { status: string }) {
  const tone =
    status === "Descriptive comparison"
      ? "border-accent/40 bg-accent-soft text-accent"
      : status === "Exploratory comparison"
        ? "border-warn/40 bg-warn/10 text-warn"
        : "border-line bg-surface-2 text-muted";
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${tone}`}>
      {status}
    </span>
  );
}

function PersonalRecordsSection({
  workouts,
  units,
}: {
  workouts: AnalyticsWorkout[];
  units: Units;
}) {
  const records = computePersonalRecords(workouts);
  return (
    <section aria-labelledby="pr-heading" className="mt-10">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="eyebrow">Personal records</p>
          <h2 id="pr-heading" className="mt-1 text-xl font-extrabold tracking-tight">
            Best working sets by exercise
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
            Completed normal working sets only. Warm-up, drop, failure and incomplete sets are excluded
            from best results and counted below. Records are grouped by exercise, metric and load
            convention so different logging conventions are never mixed silently.
          </p>
        </div>
      </div>

      {records.length === 0 ? (
        <div className="surface-card mt-4 p-5 text-sm text-muted">
          No completed working sets are recorded yet.
        </div>
      ) : (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {records.map((record) => {
            const convention = record.snapshot.convention
              ? conventionLabels[record.snapshot.convention]
              : null;
            return (
              <article key={record.key} className="surface-card p-4 md:p-5">
                <header className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-3">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold tracking-tight">{record.name}</h3>
                    <p className="mt-0.5 text-xs text-muted">
                      {metricLabels[record.snapshot.metric] ?? record.snapshot.metric}
                      {convention ? ` · ${convention}` : " · Convention unknown"}
                      {" · "}
                      <span className="font-mono">
                        {record.sessionCount} session{record.sessionCount === 1 ? "" : "s"}
                      </span>
                    </p>
                  </div>
                  <span
                    className={
                      "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.66rem] font-semibold " +
                      (record.comparable
                        ? "border-accent/35 bg-accent-soft text-accent"
                        : "border-warn/40 bg-warn/10 text-warn")
                    }
                  >
                    <Trophy aria-hidden="true" className="size-3" />
                    {record.comparable ? "Comparable" : "Not auto-compared"}
                  </span>
                </header>

                {record.comparabilityNote ? (
                  <p className="mt-3 rounded-lg border border-warn/35 bg-warn/10 px-3 py-2 text-xs leading-relaxed text-warn">
                    {record.comparabilityNote}
                  </p>
                ) : null}

                <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                  <div className="rounded-lg border border-line bg-bg px-3 py-2.5">
                    <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
                      Best working set
                    </dt>
                    <dd className="mt-1 font-mono text-sm font-bold">
                      {record.bestSet
                        ? formatSetResult(record.bestSet.set, record.snapshot, units)
                        : "—"}
                    </dd>
                    {record.bestSet ? (
                      <dd className="mt-1 text-xs text-muted">
                        <Link
                          href={`/workouts/${record.bestSet.workoutId}`}
                          className="underline-offset-2 hover:text-accent hover:underline"
                        >
                          {formatDate(record.bestSet.date, record.bestSet.timezone)}
                        </Link>{" "}
                        · {record.bestSet.workoutTitle}
                      </dd>
                    ) : null}
                  </div>

                  <div className="rounded-lg border border-line bg-bg px-3 py-2.5">
                    <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
                      Best estimated 1RM
                    </dt>
                    {record.e1rmUnsupportedReason ? (
                      <dd className="mt-1 text-xs leading-relaxed text-muted">
                        Not computed — {record.e1rmUnsupportedReason}
                      </dd>
                    ) : record.bestE1rm ? (
                      <>
                        <dd className="mt-1 font-mono text-sm font-bold">
                          {formatLoad(record.bestE1rm.value, units)}
                        </dd>
                        <dd className="mt-1 text-xs text-muted">
                          <Link
                            href={`/workouts/${record.bestE1rm.ref.workoutId}`}
                            className="underline-offset-2 hover:text-accent hover:underline"
                          >
                            {formatDate(record.bestE1rm.ref.date, record.bestE1rm.ref.timezone)}
                          </Link>{" "}
                          · {record.bestE1rm.ref.workoutTitle}
                        </dd>
                      </>
                    ) : (
                      <dd className="mt-1 text-xs leading-relaxed text-muted">
                        Not computed — no working set with 1–10 reps and a recorded load.
                      </dd>
                    )}
                  </div>

                  <div className="rounded-lg border border-line bg-bg px-3 py-2.5 sm:col-span-2">
                    <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
                      Best session volume load
                    </dt>
                    {record.volumeUnsupportedReason ? (
                      <dd className="mt-1 text-xs leading-relaxed text-muted">
                        Not computed — {record.volumeUnsupportedReason}
                      </dd>
                    ) : record.bestVolume ? (
                      <dd className="mt-1 text-sm">
                        <span className="font-mono font-bold">
                          {formatLoad(record.bestVolume.valueKg, units, 0)}
                        </span>
                        <span className="ml-2 text-xs text-muted">
                          <Link
                            href={`/workouts/${record.bestVolume.workoutId}`}
                            className="underline-offset-2 hover:text-accent hover:underline"
                          >
                            {formatDate(
                              `${record.bestVolume.dateKey}T12:00:00.000Z`,
                              "UTC",
                            )}
                          </Link>{" "}
                          · {record.bestVolume.title}
                        </span>
                      </dd>
                    ) : (
                      <dd className="mt-1 text-xs leading-relaxed text-muted">
                        Not computed — no eligible working set.
                      </dd>
                    )}
                  </div>
                </dl>

                <p className="mt-3 text-xs text-muted">
                  {record.workingSetCount} working set{record.workingSetCount === 1 ? "" : "s"} included.
                  Excluded: {record.excludedSetCounts.warmup} warm-up, {record.excludedSetCounts.drop} drop,{" "}
                  {record.excludedSetCounts.failure} failure, {record.excludedSetCounts.incomplete} incomplete.
                </p>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default async function ProgressPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, SearchValue>>;
}) {
  const user = await requireUser();
  const query = await searchParams;
  const timezone = user.timezone || "UTC";
  const units = user.units as Units;
  const db = getDb();
  const now = new Date();
  const [workouts, bodyMeasurementRows] = await Promise.all([
    loadAnalyticsWorkouts(db, user.id),
    db
      .select({
        date: hevyBodyMeasurements.date,
        measurements: hevyBodyMeasurements.measurements,
      })
      .from(hevyBodyMeasurements)
      .where(eq(hevyBodyMeasurements.userId, user.id))
      .orderBy(desc(hevyBodyMeasurements.date))
      .limit(12),
  ]);
  const bodyMeasurements = bodyMeasurementRows.map((row) => ({
    date: row.date,
    measurements: row.measurements,
  }));
  const refs = listExerciseRefs(workouts);

  const requestedExercise = pick(query.exercise);
  const range = normalizeProgressRange(pick(query.range));
  const rangeStart = progressRangeStart(range, now);
  const selectedRef = refs.find((ref) => ref.key === requestedExercise) ?? refs[0] ?? null;
  const progress = selectedRef
    ? buildExerciseProgress(workouts, selectedRef.key, { since: rangeStart })
    : null;
  const frequency = weeklyFrequency(workouts, timezone, { weeks: 8, now });

  if (workouts.length === 0 || !selectedRef) {
    return (
      <div className="animate-fade-rise">
        <PageHeader
          eyebrow="Progress"
          title="Performance & context explorer"
          description="Estimated 1RM trends, personal records and observational comparisons from your own completed workouts."
        />
        <EmptyState
          icon={<ChartNoAxesColumn aria-hidden="true" className="size-5" />}
          title="Nothing to compare yet"
          description="Log and finish a few workouts with optional pre-workout check-ins, then compare performance across conditions here."
          action={
            <Link href="/train" className={buttonVariants({ variant: "primary" })}>
              Start training <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          }
        />
        <HevyMeasurements rows={bodyMeasurements} units={units} timezone={timezone} />
      </div>
    );
  }

  const factorIdRaw = pick(query.factor);
  const factorId: FactorId =
    contextFactors.find((factor) => factor.id === factorIdRaw)?.id ?? contextFactors[0].id;
  const validOutcomes = outcomesForMetric(selectedRef.snapshot.metric);
  const requestedOutcome = pick(query.outcome);
  const validOutcome = validOutcomes.find((outcome) => outcome.id === requestedOutcome)?.id ?? null;

  const explorerFilters = {
    routine: pick(query.routine) || "all",
    position: pick(query.position) || "all",
    repMin: pick(query.repMin),
    repMax: pick(query.repMax),
    rpeMin: pick(query.rpeMin),
    rpeMax: pick(query.rpeMax),
  };
  const explorer = buildContextExplorer(workouts, {
    exerciseKey: selectedRef.key,
    factorId,
    outcomeId: validOutcome,
    filters: explorerFilters,
  });

  const selectedSnapshot = selectedRef.snapshot;
  const selectedConvention = selectedSnapshot.convention
    ? conventionLabels[selectedSnapshot.convention]
    : null;

  const durationTrend = buildDurationTrend(workouts, { range, now });
  const consistency = buildTrainingConsistency(workouts, {
    timezone,
    weeks: 12,
    now,
  });
  const muscleExposure = buildMuscleExposure(workouts, timezone, {
    weeks: 12,
    now,
  });
  const repeatLoad = buildRepeatLoadRepPerformance(workouts, {
    exerciseKey: selectedRef.key,
    since: rangeStart,
  });
  const insights = buildInsights(workouts, {
    timezone,
    now,
    range,
    weeks: 12,
    exerciseKey: selectedRef.key,
  });

  const metricUnit = explorer.outcome?.unit ?? "kg";
  const totalRecentSessions = frequency.reduce((sum, point) => sum + point.count, 0);
  const maxWeekCount = Math.max(...frequency.map((point) => point.count), 1);

  const e1rmChartData: ProgressChartDatum[] = (progress?.points ?? []).map((point) => ({
    id: point.workoutId,
    label: formatDate(point.date, point.timezone),
    value: point.e1rm === null ? null : fromKg(point.e1rm, units),
    detail: `${point.title} · ${point.workingSetCount} working set${point.workingSetCount === 1 ? "" : "s"}`,
  }));
  const volumeChartData: ProgressChartDatum[] = (progress?.points ?? []).map((point) => ({
    id: point.workoutId,
    label: formatDate(point.date, point.timezone),
    value: point.volumeKg === null ? null : fromKg(point.volumeKg, units),
    detail: `${point.title} · ${point.workingSetCount} working set${point.workingSetCount === 1 ? "" : "s"}`,
  }));
  const e1rmValueCount = (progress?.points ?? []).filter((point) => point.e1rm !== null).length;
  const volumeValueCount = (progress?.points ?? []).filter((point) => point.volumeKg !== null).length;

  const formKey = JSON.stringify(query);

  return (
    <div className="animate-fade-rise">
      <PageHeader
        eyebrow="Progress"
        title="Performance & context explorer"
        description="Estimated 1RM trends, volume, session frequency, personal records and observational comparisons. Everything here is descriptive — associations in your own logs are not proof of cause and effect."
        actions={
          <div className="flex flex-wrap gap-2">
            {process.env.REPLAB_LOCAL_ANALYTICS_ENABLED === "true" ? (
              <Link href="/local-analytics" className={buttonVariants({ variant: "secondary", size: "sm" })}>
                Multisource analytics
              </Link>
            ) : null}
            <Link href="/demo" className={buttonVariants({ variant: "secondary", size: "sm" })}>
              View synthetic demo
            </Link>
          </div>
        }
      />

      {/* Exercise picker */}
      <section className="surface-card p-4 md:p-5" aria-label="Choose exercise">
        <form
          key={`exercise-${selectedRef.key}-${range}`}
          method="get"
          action="/progress"
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
        >
          <label className="grid min-w-0 flex-1 gap-1.5 text-xs font-semibold text-muted">
            Exercise
            <select name="exercise" defaultValue={selectedRef.key} className="field-input">
              {refs.map((ref) => {
                const convention = ref.snapshot.convention
                  ? conventionLabels[ref.snapshot.convention]
                  : null;
                return (
                  <option key={ref.key} value={ref.key}>
                    {ref.name} · {metricLabels[ref.snapshot.metric] ?? ref.snapshot.metric}
                    {convention ? ` · ${convention}` : " · convention unknown"} · {ref.workoutCount} session
                    {ref.workoutCount === 1 ? "" : "s"}
                  </option>
                );
              })}
            </select>
          </label>
          <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-muted sm:w-48">
            Date range
            <select name="range" defaultValue={range} className="field-input">
              {PROGRESS_RANGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className={buttonVariants({ variant: "primary" })}>
            View exercise
          </button>
        </form>
        <p className="mt-2.5 text-xs text-muted">
          {selectedSnapshot.name} · {selectedSnapshot.equipment} ·{" "}
          {metricLabels[selectedSnapshot.metric] ?? selectedSnapshot.metric}
          {selectedConvention ? ` · ${selectedConvention}` : " · load convention unknown"} ·{" "}
          {progressRangeLabel(range)}
        </p>
      </section>

      {/* Progress summary + charts */}
      {progress === null ? (
        <div className="surface-card mt-5 p-5 text-sm leading-relaxed text-muted">
          <p className="font-semibold text-ink">
            {range === "all"
              ? "No completed working sets for this exercise yet."
              : `No completed working sets in the ${progressRangeLabel(range).toLowerCase()}.`}
          </p>
          <p className="mt-1">
            {range === "all"
              ? `Warm-up, drop, failure and incomplete sets never count as working sets. Complete a normal working set for ${selectedSnapshot.name} to see trends and records.`
              : `Try a wider date range or complete a normal working set for ${selectedSnapshot.name}. Warm-up, drop, failure and incomplete sets are excluded.`}
          </p>
        </div>
      ) : (
        <>
          <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="surface-card p-4">
              <p className="eyebrow">Sessions</p>
              <p className="mt-1.5 font-mono text-2xl font-bold">{progress.sessionCount}</p>
              <p className="mt-0.5 text-xs text-muted">
                {progressRangeLabel(range)} · one observation per workout
              </p>
            </div>
            <div className="surface-card p-4">
              <p className="eyebrow">Latest e1RM</p>
              {progress.e1rmUnsupportedReason ? (
                <p className="mt-1.5 text-sm font-semibold text-muted">Not supported</p>
              ) : (
                <p className="mt-1.5 font-mono text-2xl font-bold">
                  {formatLoad(progress.latestE1rm, units)}
                </p>
              )}
              <p className="mt-0.5 text-xs text-muted">Epley estimate, not measured</p>
            </div>
            <div className="surface-card p-4">
              <p className="eyebrow">Best e1RM</p>
              {progress.e1rmUnsupportedReason ? (
                <p className="mt-1.5 text-sm font-semibold text-muted">Not supported</p>
              ) : (
                <p className="mt-1.5 font-mono text-2xl font-bold">
                  {formatLoad(progress.bestE1rm, units)}
                </p>
              )}
              <p className="mt-0.5 text-xs text-muted">Working sets, 1–10 reps</p>
            </div>
            <div className="surface-card p-4">
              <p className="eyebrow">Best session volume</p>
              {progress.volumeUnsupportedReason ? (
                <p className="mt-1.5 text-sm font-semibold text-muted">Not supported</p>
              ) : (
                <p className="mt-1.5 font-mono text-2xl font-bold">
                  {formatLoad(progress.bestVolumeKg, units, 0)}
                </p>
              )}
              <p className="mt-0.5 text-xs text-muted">Load × reps, working sets</p>
            </div>
          </div>

          <div className="mt-5 grid gap-4 xl:grid-cols-2">
            <section className="surface-card p-4 md:p-5" aria-labelledby="e1rm-heading">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 id="e1rm-heading" className="flex items-center gap-2 text-lg font-bold tracking-tight">
                    <ChartNoAxesColumn aria-hidden="true" className="size-4 text-accent" />
                    Estimated 1RM trend
                  </h2>
                  <p className="mt-0.5 text-xs text-muted">
                    Best Epley estimate per session · {units} · {progressRangeLabel(range)} · completed
                    working sets only
                  </p>
                </div>
                {progress.e1rmUnsupportedReason ? null : (
                  <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.66rem] text-muted">
                    n = {e1rmValueCount}
                  </span>
                )}
              </div>
              {progress.e1rmUnsupportedReason ? (
                <p className="mt-4 flex items-start gap-2 rounded-lg border border-line bg-bg px-3.5 py-3 text-sm leading-relaxed text-muted">
                  <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  <span>No e1RM chart: {progress.e1rmUnsupportedReason}</span>
                </p>
              ) : (
                <div className="mt-4">
                  <ProgressChart
                    kind="line"
                    data={e1rmChartData}
                    unit={units}
                    seriesName="Estimated 1RM"
                    ariaLabel={`Estimated one-repetition maximum trend for ${progress.name} across ${e1rmValueCount} sessions. Exact values are listed in the accessible table in this section.`}
                  />
                </div>
              )}
            </section>

            <section className="surface-card p-4 md:p-5" aria-labelledby="volume-heading">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 id="volume-heading" className="flex items-center gap-2 text-lg font-bold tracking-tight">
                    <BarChart3 aria-hidden="true" className="size-4 text-accent" />
                    Working-set volume
                  </h2>
                  <p className="mt-0.5 text-xs text-muted">
                    Load × reps per session · {units} · {progressRangeLabel(range)} · unknown when no
                    eligible set
                  </p>
                </div>
                {progress.volumeUnsupportedReason ? null : (
                  <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.66rem] text-muted">
                    n = {volumeValueCount}
                  </span>
                )}
              </div>
              {progress.volumeUnsupportedReason ? (
                <p className="mt-4 flex items-start gap-2 rounded-lg border border-line bg-bg px-3.5 py-3 text-sm leading-relaxed text-muted">
                  <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  <span>No volume chart: {progress.volumeUnsupportedReason}</span>
                </p>
              ) : (
                <div className="mt-4">
                  <ProgressChart
                    kind="bar"
                    data={volumeChartData}
                    unit={units}
                    seriesName="Volume load"
                    ariaLabel={`Working-set volume load per session for ${progress.name} across ${volumeValueCount} sessions. Exact values are listed in the accessible table in this section.`}
                  />
                </div>
              )}
            </section>
          </div>

          <section className="surface-card mt-4 p-4 md:p-5" aria-labelledby="progress-table-heading">
            <h2 id="progress-table-heading" className="text-base font-bold tracking-tight">
              Session-by-session values
            </h2>
            <p className="mt-1 text-xs text-muted">
              Accessible table alternative for both charts ({progressRangeLabel(range)}). Each row is one
              completed workout; duplicate exercise entries in the same workout are combined into one
              observation.
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <caption className="sr-only">
                  Estimated 1RM, working-set volume and best set for {progress.name} in each completed
                  workout
                </caption>
                <thead>
                  <tr className="border-b border-line text-xs uppercase tracking-wider text-muted">
                    <th scope="col" className="px-2 py-2 font-semibold">Date</th>
                    <th scope="col" className="px-2 py-2 font-semibold">Session</th>
                    <th scope="col" className="px-2 py-2 font-semibold">Working sets</th>
                    <th scope="col" className="px-2 py-2 font-semibold">e1RM</th>
                    <th scope="col" className="px-2 py-2 font-semibold">Volume</th>
                    <th scope="col" className="px-2 py-2 font-semibold">Best set</th>
                  </tr>
                </thead>
                <tbody>
                  {progress.points.map((point) => {
                    const row = workouts.find((workout) => workout.id === point.workoutId);
                    const snapshot = row?.exercises.find(
                      (exercise) =>
                        exercise.exerciseId === selectedRef.exerciseId &&
                        exercise.snapshot.metric === selectedSnapshot.metric &&
                        exercise.snapshot.convention === selectedSnapshot.convention,
                    )?.snapshot ?? selectedSnapshot;
                    return (
                      <tr key={point.workoutId} className="border-b border-line/60">
                        <td className="whitespace-nowrap px-2 py-2.5">
                          {formatDate(point.date, point.timezone)}
                        </td>
                        <td className="px-2 py-2.5">
                          <Link
                            href={`/workouts/${point.workoutId}`}
                            className="font-medium underline-offset-2 hover:text-accent hover:underline"
                          >
                            {point.title}
                          </Link>
                        </td>
                        <td className="px-2 py-2.5 font-mono">{point.workingSetCount}</td>
                        <td className="px-2 py-2.5 font-mono">
                          {point.e1rm === null ? "—" : formatLoad(point.e1rm, units)}
                        </td>
                        <td className="px-2 py-2.5 font-mono">
                          {point.volumeKg === null ? "—" : formatLoad(point.volumeKg, units, 0)}
                        </td>
                        <td className="px-2 py-2.5 font-mono text-xs">
                          {point.bestSet
                            ? formatSetResult(
                                {
                                  actualLoadKg: point.bestSet.loadKg,
                                  actualReps: point.bestSet.reps,
                                  actualRpe: point.bestSet.rpe,
                                  durationSeconds: point.bestSet.durationSeconds,
                                  distanceM: point.bestSet.distanceM,
                                },
                                snapshot,
                                units,
                              )
                            : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {progress.e1rmUnsupportedReason ? (
              <p className="mt-3 text-xs text-muted">{progress.e1rmUnsupportedReason}</p>
            ) : null}
            {progress.volumeUnsupportedReason ? (
              <p className="mt-1 text-xs text-muted">{progress.volumeUnsupportedReason}</p>
            ) : null}
          </section>
        </>
      )}

      {/* Session duration trend + training consistency */}
      <div className="mt-5 grid min-w-0 gap-4 xl:grid-cols-2">
        <DurationTrendSection trend={durationTrend} idPrefix="progress-duration" />
        <ConsistencySection consistency={consistency} idPrefix="progress-consistency" />
      </div>

      <MuscleExposureSection result={muscleExposure} />

      {/* Repeat-load rep performance for the selected exercise */}
      <div className="mt-5 min-w-0">
        <RepeatLoadSection
          result={repeatLoad}
          units={units}
          idPrefix="progress-repeat-load"
          title={`Repeat-load reps · ${selectedRef.name}`}
        />
      </div>

      {/* Session frequency */}
      <section className="surface-card mt-5 p-4 md:p-5" aria-labelledby="frequency-heading">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 id="frequency-heading" className="flex items-center gap-2 text-lg font-bold tracking-tight">
              <BarChart3 aria-hidden="true" className="size-4 text-accent" />
              Session frequency
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Completed workouts per week, Monday start in your saved timezone · abandoned sessions excluded
            </p>
          </div>
          <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.66rem] text-muted">
            {totalRecentSessions} in last {frequency.length} weeks
          </span>
        </div>

        <ol className="mt-4 grid grid-cols-8 gap-1 sm:gap-2" aria-label="Completed sessions per week">
          {frequency.map((point) => {
            const date = new Date(`${point.weekStart}T12:00:00.000Z`);
            const label = formatDate(date, "UTC");
            const shortLabel = new Intl.DateTimeFormat("en", {
              month: "short",
              day: "numeric",
              timeZone: "UTC",
            }).format(date);
            const height = point.count === 0 ? 4 : Math.max(10, Math.round((point.count / maxWeekCount) * 100));
            return (
              <li
                key={point.weekStart}
                className="flex min-w-0 flex-col items-center gap-1.5"
                aria-label={`Week of ${label}: ${point.count} completed session${point.count === 1 ? "" : "s"}`}
                title={`Week of ${label}: ${point.count}`}
              >
                <span className="font-mono text-xs font-bold">{point.count}</span>
                <span className="flex h-24 w-full max-w-10 items-end justify-center rounded-md border border-line bg-bg p-1">
                  <span
                    className={"block w-full rounded-sm " + (point.count > 0 ? "bg-accent" : "bg-line")}
                    style={{ height: `${height}%` }}
                  />
                </span>
                <span className="whitespace-nowrap text-center text-[0.6rem] leading-tight text-muted sm:text-[0.66rem]">
                  {shortLabel}
                </span>
              </li>
            );
          })}
        </ol>
      </section>

      <PersonalRecordsSection workouts={workouts} units={units} />
      <HevyMeasurements rows={bodyMeasurements} units={units} timezone={timezone} />

      <InsightsPanel
        insights={insights}
        idPrefix="progress-insights"
        title="Traceable insights for this view"
        description="Deterministic summaries built from your completed workouts and the current exercise and date range. Expand evidence to see the exact sessions behind each statement."
      />

      {/* Context explorer */}
      <section className="mt-10" aria-labelledby="explorer-heading">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="eyebrow">Context explorer</p>
            <h2 id="explorer-heading" className="mt-1 text-xl font-extrabold tracking-tight">
              Compare sessions by context factor
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
              Pick an exercise, a factor and optional filters. Each completed workout contributes at most
              one summarized observation. Small samples are labelled honestly and never produce a difference
              estimate until each group has at least 3 observations.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-2.5 py-1 text-[0.68rem] font-semibold text-muted">
            <FlaskConical aria-hidden="true" className="size-3.5 text-accent" />
            Observational · descriptive only
          </span>
        </div>

        <form
          key={formKey}
          method="get"
          action="/progress"
          className="surface-card mt-4 grid gap-3 p-4 md:grid-cols-2 md:p-5 xl:grid-cols-4"
        >
          <input type="hidden" name="range" value={range} />
          <label className="grid gap-1.5 text-xs font-semibold text-muted">
            Exercise
            <select name="exercise" defaultValue={selectedRef.key} className="field-input">
              {refs.map((ref) => (
                <option key={ref.key} value={ref.key}>
                  {ref.name} · {ref.snapshot.metric}
                  {ref.snapshot.convention ? ` · ${ref.snapshot.convention}` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-xs font-semibold text-muted">
            Context factor
            <select name="factor" defaultValue={factorId} className="field-input">
              {contextFactors.map((factor) => (
                <option key={factor.id} value={factor.id}>
                  {factor.label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-xs font-semibold text-muted">
            Outcome
            <select name="outcome" defaultValue={explorer.outcomeId ?? validOutcomes[0]?.id} className="field-input">
              {validOutcomes.map((outcome) => (
                <option key={outcome.id} value={outcome.id}>
                  {outcome.label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-xs font-semibold text-muted">
            Routine
            <select name="routine" defaultValue={explorer.filters.routine} className="field-input">
              <option value="all">All routines / open sessions</option>
              {explorer.routineOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-xs font-semibold text-muted">
            Logged position
            <select name="position" defaultValue={explorer.filters.position} className="field-input">
              <option value="all">Any position</option>
              <option value="first">First exercise only</option>
              <option value="later">After the first</option>
            </select>
          </label>
          <label className="grid gap-1.5 text-xs font-semibold text-muted">
            Rep range (min / max)
            <span className="grid grid-cols-2 gap-2">
              <input
                type="number"
                name="repMin"
                min={0}
                max={999}
                step={1}
                inputMode="numeric"
                placeholder="Min"
                defaultValue={explorer.filters.repMin ?? ""}
                className="field-input"
                aria-label="Minimum reps"
              />
              <input
                type="number"
                name="repMax"
                min={0}
                max={999}
                step={1}
                inputMode="numeric"
                placeholder="Max"
                defaultValue={explorer.filters.repMax ?? ""}
                className="field-input"
                aria-label="Maximum reps"
              />
            </span>
          </label>
          <label className="grid gap-1.5 text-xs font-semibold text-muted">
            RPE range (min / max)
            <span className="grid grid-cols-2 gap-2">
              <input
                type="number"
                name="rpeMin"
                min={1}
                max={10}
                step={0.5}
                inputMode="decimal"
                placeholder="Min"
                defaultValue={explorer.filters.rpeMin ?? ""}
                className="field-input"
                aria-label="Minimum RPE"
              />
              <input
                type="number"
                name="rpeMax"
                min={1}
                max={10}
                step={0.5}
                inputMode="decimal"
                placeholder="Max"
                defaultValue={explorer.filters.rpeMax ?? ""}
                className="field-input"
                aria-label="Maximum RPE"
              />
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-2 md:col-span-2 xl:col-span-3">
            <button type="submit" className={buttonVariants({ variant: "primary" })}>
              Update comparison
            </button>
            <Link
              href={`/progress?exercise=${encodeURIComponent(selectedRef.key)}&factor=${factorId}${range === "all" ? "" : `&range=${range}`}`}
              className={buttonVariants({ variant: "ghost" })}
            >
              Reset filters
            </Link>
          </div>
        </form>

        <div className="mt-4 rounded-xl border border-line bg-surface px-4 py-3 text-xs leading-relaxed text-muted">
          <p>
            <span className="font-semibold text-ink">{explorer.factor.label}:</span>{" "}
            {explorer.factor.description} Groups: “{explorer.factor.groups[0]}” vs “{explorer.factor.groups[1]}”.
            Source: {explorer.factor.source === "check_in" ? "pre-workout check-in (optional field)" : "computed automatically from session data"}.
          </p>
          {explorer.outcome ? (
            <p className="mt-1">
              <span className="font-semibold text-ink">Outcome — {explorer.outcome.label}:</span>{" "}
              {explorer.outcome.description}
            </p>
          ) : null}
          <p className="mt-1">
            {explorer.totalCompletedWorkouts} completed workout
            {explorer.totalCompletedWorkouts === 1 ? "" : "s"} total · {explorer.workoutsWithExercise} contain{" "}
            {explorer.exerciseName ?? "this exercise"} · {explorer.eligibleObservations} eligible observation
            {explorer.eligibleObservations === 1 ? "" : "s"} after filters · {explorer.missingContext} missing
            factor value{explorer.missingContext === 1 ? "" : "s"} kept outside both groups ·{" "}
            {explorer.excludedWorkouts} excluded by filters or unavailable outcome.
          </p>
        </div>

        {!explorer.supported ? (
          <div className="surface-card mt-4 p-5 text-sm leading-relaxed text-muted">
            {explorer.unsupportedReason ?? "This outcome is not supported for this exercise."}
          </div>
        ) : explorer.exerciseFound ? (
          <>
            <div className="mt-4 grid gap-4 lg:grid-cols-[1.3fr_0.7fr]">
              <div className="grid gap-4 sm:grid-cols-2">
                {explorer.groups.map((group) => (
                  <article key={group.label} className="surface-card p-4 md:p-5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold">{group.label}</h3>
                      <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.68rem] font-semibold text-muted">
                        n = {group.n}
                      </span>
                    </div>
                    <p className="mt-3 font-mono text-3xl font-extrabold tracking-tight">
                      {group.median === null
                        ? "—"
                        : formatMetricValue(group.median, metricUnit, units)}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      Median · IQR{" "}
                      {group.iqr === null
                        ? "needs at least 4 observations"
                        : `${formatMetricValue(group.iqr[0], metricUnit, units)} – ${formatMetricValue(group.iqr[1], metricUnit, units)}`}
                    </p>
                  </article>
                ))}

                <div className="surface-card p-4 sm:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold">
                      Group 1 minus Group 2
                    </h3>
                    <StatusBadge status={explorer.status} />
                  </div>
                  {explorer.difference === null ? (
                    <p className="mt-2 text-sm leading-relaxed text-muted">
                      No difference is shown because at least one group has fewer than 3 observations. Treat
                      this as insufficient data rather than a zero effect.
                    </p>
                  ) : (
                    <div className="mt-2">
                      <p className="font-mono text-2xl font-bold">
                        {explorer.difference > 0 ? "+" : ""}
                        {formatMetricValue(explorer.difference, metricUnit, units)}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-muted">
                        Median difference ({explorer.groups[0].label} minus {explorer.groups[1].label}).
                        {explorer.differencePercent !== null && explorer.differenceDenominatorLabel
                          ? ` ${explorer.difference > 0 ? "+" : ""}${formatNumber(explorer.differencePercent, 1)}% relative to the ${explorer.differenceDenominatorLabel} median.`
                          : ""}{" "}
                        {explorer.status === "Exploratory comparison"
                          ? "Small sample — exploratory only; do not treat this as a stable effect."
                          : "Descriptive association only — not evidence that the factor caused the difference."}
                      </p>
                    </div>
                  )}
                  {explorer.missingContext > 0 ? (
                    <p className="mt-2 text-xs text-muted">
                      {explorer.missingContext} eligible observation
                      {explorer.missingContext === 1 ? " has" : "s have"} missing or “prefer not to say”
                      context for this factor and {explorer.missingContext === 1 ? "is" : "are"} excluded from
                      both group statistics.
                    </p>
                  ) : null}
                </div>
              </div>

              <aside className="surface-card p-4 md:p-5" aria-labelledby="caveats-heading">
                <h3 id="caveats-heading" className="text-sm font-bold">
                  Caveats & interpretation
                </h3>
                <ul className="mt-2.5 grid gap-2 text-xs leading-relaxed text-muted">
                  {explorer.caveats.map((caveat) => (
                    <li key={caveat} className="flex items-start gap-2">
                      <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" />
                      <span>{caveat}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-4 grid gap-1.5 text-[0.68rem] text-muted">
                  <p>
                    <span className="font-semibold text-ink">Thresholds:</span> fewer than 3 per group =
                    insufficient; 3–7 = exploratory; 8+ = descriptive.
                  </p>
                  <p>
                    <span className="font-semibold text-ink">Unknown ≠ zero:</span> missing values are never
                    guessed as zero, “no caffeine” or good sleep.
                  </p>
                </div>
              </aside>
            </div>

            {explorer.excludedReasons.length > 0 || explorer.excludedRows.length > 0 ? (
              <details className="surface-card mt-4 p-4 md:p-5">
                <summary className="cursor-pointer text-sm font-bold">
                  Excluded sessions and reasons ({explorer.excludedRows.length})
                </summary>
                {explorer.excludedReasons.length > 0 ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {explorer.excludedReasons.map((reason) => (
                      <span
                        key={reason.reason}
                        className="rounded-full border border-line bg-surface-2 px-2.5 py-1 text-xs text-muted"
                      >
                        {reason.label}: {reason.count}
                      </span>
                    ))}
                  </div>
                ) : null}
                {explorer.excludedRows.length > 0 ? (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[480px] text-left text-sm">
                      <caption className="sr-only">
                        Sessions with {explorer.exerciseName} excluded from this comparison
                      </caption>
                      <thead>
                        <tr className="border-b border-line text-xs uppercase tracking-wider text-muted">
                          <th scope="col" className="px-2 py-2 font-semibold">Date</th>
                          <th scope="col" className="px-2 py-2 font-semibold">Session</th>
                          <th scope="col" className="px-2 py-2 font-semibold">Reason</th>
                        </tr>
                      </thead>
                      <tbody>
                        {explorer.excludedRows.map((row) => (
                          <tr key={`${row.workoutId}-${row.reason}`} className="border-b border-line/60">
                            <td className="whitespace-nowrap px-2 py-2">
                              {formatDate(row.date, row.timezone)}
                            </td>
                            <td className="px-2 py-2">
                              <Link
                                href={`/workouts/${row.workoutId}`}
                                className="underline-offset-2 hover:text-accent hover:underline"
                              >
                                {row.title}
                              </Link>
                            </td>
                            <td className="px-2 py-2 text-xs text-muted">{row.reasonLabel}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </details>
            ) : null}

            <section className="surface-card mt-4 p-4 md:p-5" aria-labelledby="source-table-heading">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 id="source-table-heading" className="text-base font-bold tracking-tight">
                    Source sessions ({explorer.rows.length})
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    Every eligible observation, including rows where the factor value is unknown. Filtered sets
                    (rep/RPE ranges) are applied before the per-session outcome is summarized.
                  </p>
                </div>
                <span className="rounded-full border border-line bg-surface-2 px-2.5 py-1 text-[0.68rem] font-semibold text-muted">
                  All rows: Your log (no sample data)
                </span>
              </div>

              {explorer.rows.length === 0 ? (
                <p className="mt-4 rounded-lg border border-line bg-bg px-3.5 py-3 text-sm text-muted">
                  No eligible observations for this exercise, factor and filters yet. Adjust the filters or
                  finish more workouts with optional check-ins.
                </p>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <caption className="sr-only">
                      Eligible observations for {explorer.exerciseName}, outcome {explorer.outcome?.label},
                      factor {explorer.factor.label}
                    </caption>
                    <thead>
                      <tr className="border-b border-line text-xs uppercase tracking-wider text-muted">
                        <th scope="col" className="px-2 py-2 font-semibold">Date</th>
                        <th scope="col" className="px-2 py-2 font-semibold">Session</th>
                        <th scope="col" className="px-2 py-2 font-semibold">Source</th>
                        <th scope="col" className="px-2 py-2 font-semibold">Outcome</th>
                        <th scope="col" className="px-2 py-2 font-semibold">{explorer.factor.label}</th>
                        <th scope="col" className="px-2 py-2 font-semibold">Group</th>
                        <th scope="col" className="px-2 py-2 font-semibold">Sets used</th>
                      </tr>
                    </thead>
                    <tbody>
                      {explorer.rows.map((row) => (
                        <tr key={row.workoutId} className="border-b border-line/60">
                          <td className="whitespace-nowrap px-2 py-2.5">
                            {formatDate(row.date, row.timezone)}
                          </td>
                          <td className="px-2 py-2.5">
                            <Link
                              href={`/workouts/${row.workoutId}`}
                              className="font-medium underline-offset-2 hover:text-accent hover:underline"
                            >
                              {row.title}
                            </Link>
                            <span className="block text-[0.68rem] text-muted">
                              {formatDateTime(row.date, row.timezone)}
                            </span>
                          </td>
                          <td className="px-2 py-2.5">
                            <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[0.64rem] font-semibold text-muted">
                              {row.source === "sample" ? "Sample" : "Your log"}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-2 py-2.5 font-mono">
                            {formatMetricValue(row.value, metricUnit, units)}
                          </td>
                          <td className="px-2 py-2.5 text-xs">{factorDetail(row, factorId)}</td>
                          <td className="px-2 py-2.5 text-xs">
                            {row.group === null ? (
                              <span className="text-warn">Unknown</span>
                            ) : (
                              row.groupLabel
                            )}
                          </td>
                          <td className="px-2 py-2.5 font-mono text-xs">{row.workingSetCountUsed}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        ) : (
          <div className="surface-card mt-4 p-5 text-sm leading-relaxed text-muted">
            No completed workouts contain this exercise yet.
          </div>
        )}
      </section>
    </div>
  );
}
