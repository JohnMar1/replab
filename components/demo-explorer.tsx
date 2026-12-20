"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  ChartNoAxesColumn,
  FlaskConical,
  History,
  House,
  Info,
  Moon,
  Trophy,
} from "lucide-react";
import { ProgressChart, type ProgressChartDatum } from "@/components/progress-chart";
import {
  ConsistencySection,
  DurationTrendSection,
  RepeatLoadSection,
} from "@/components/analytics-sections";
import { InsightsPanel } from "@/components/insights-panel";
import { buttonVariants } from "@/components/ui/button";
import {
  buildContextExplorer,
  contextFactors,
  defaultOutcomeByMetric,
  outcomesForMetric,
  type ExplorerRow,
  type FactorId,
  type OutcomeId,
} from "@/lib/analytics/context";
import {
  buildExerciseProgress,
  computePersonalRecords,
  listExerciseRefs,
  summarizeSession,
  type MetricUnit,
} from "@/lib/analytics/engine";
import {
  buildInsights,
  buildRepeatLoadPerformance,
  buildSessionDurationTrend,
  buildTrainingConsistency,
  type TrainingConsistency,
} from "@/lib/analytics/insights";
import type { AnalyticsWorkout } from "@/lib/analytics/types";
import { mealStatusLabels } from "@/lib/context/labels";
import type { CheckInFields } from "@/lib/types";
import { formatDate, formatNumber } from "@/lib/utils";
import { formatSeconds, formatSetResult } from "@/lib/workouts/format";
import { cn } from "@/lib/utils";

type TabId = "today" | "history" | "progress" | "context";

const TABS: { id: TabId; label: string; icon: typeof House }[] = [
  { id: "today", label: "Today", icon: House },
  { id: "history", label: "History", icon: History },
  { id: "progress", label: "Progress", icon: ChartNoAxesColumn },
  { id: "context", label: "Context explorer", icon: FlaskConical },
];

function StatusBadge({ status }: { status: string }) {
  const tone =
    status === "Descriptive comparison"
      ? "border-accent/40 bg-accent-soft text-accent"
      : status === "Exploratory comparison"
        ? "border-warn/40 bg-warn/10 text-warn"
        : "border-line bg-surface-2 text-muted";
  return (
    <span className={cn("inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold", tone)}>
      {status}
    </span>
  );
}

function formatMetricValue(value: number, unit: MetricUnit): string {
  if (unit === "kg") return `${formatNumber(value, 1)} kg`;
  if (unit === "seconds") return formatSeconds(value);
  if (unit === "m") return `${formatNumber(value, 1)} m`;
  return `${formatNumber(value, 1)} reps`;
}

function checkInSummary(context: CheckInFields | null): string {
  if (!context) return "No check-in recorded";
  const parts = [
    context.sleepHours === null ? "Sleep unknown" : `Sleep ${formatNumber(context.sleepHours, 1)} h`,
    context.energy === null ? "Energy unknown" : `Energy ${context.energy}/5`,
    context.caffeineUsed === null
      ? "Caffeine unknown"
      : context.caffeineUsed
        ? "Caffeine yes"
        : "No caffeine",
  ];
  return parts.join(" / ");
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
        : `${context.mealTimingMinutes} min since last meal`;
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
      return "-";
  }
}

function StatCard({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="surface-card p-4">
      <p className="text-[0.66rem] font-semibold uppercase tracking-wider text-muted">{label}</p>
      <p className="mt-1.5 font-mono text-2xl font-extrabold tracking-tight">{value}</p>
      <p className="mt-1 text-xs leading-relaxed text-muted">{hint}</p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Today                                                                      */
/* -------------------------------------------------------------------------- */

function DemoToday({
  workouts,
  consistency,
  demoNowIso,
  onOpenTab,
}: {
  workouts: AnalyticsWorkout[];
  consistency: TrainingConsistency;
  demoNowIso: string;
  onOpenTab: (tab: TabId) => void;
}) {
  const sorted = useMemo(
    () => workouts.slice().sort((a, b) => b.startAt.localeCompare(a.startAt)),
    [workouts],
  );
  const latest = sorted[0] ?? null;
  const latestSummary = latest ? summarizeSession(latest) : null;
  const frequency = consistency.windowPoints;
  const maxWeekCount = Math.max(...frequency.map((point) => point.count), 1);
  const activeWeeks = consistency.activeWeeks;
  const totalSessions = workouts.length;
  const insights = useMemo(
    () =>
      buildInsights(workouts, {
        timezone: workouts[0]?.timezone ?? "Europe/Prague",
        now: new Date(demoNowIso),
        units: "kg",
      }),
    [workouts, demoNowIso],
  );
  const refs = useMemo(() => listExerciseRefs(workouts), [workouts]);
  const benchKey = refs.find((ref) => ref.exerciseId === "bench")?.key ?? refs[0]?.key ?? null;
  const benchProgress = benchKey ? buildExerciseProgress(workouts, benchKey) : null;
  const bestE1rm = benchProgress?.bestE1rm ?? null;

  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Completed sessions"
          value={String(totalSessions)}
          hint={`Across ${activeWeeks} active training weeks in the sample block.`}
        />
        <StatCard
          label="Exercises logged"
          value={String(refs.length)}
          hint="Barbell lifts, dumbbells, pull-ups and a timed core hold."
        />
        <StatCard
          label="Best bench e1RM"
          value={bestE1rm === null ? "-" : `${formatNumber(bestE1rm, 1)} kg`}
          hint="Epley estimate from working sets with 1-10 reps. Not a tested max."
        />
        <StatCard
          label="Check-ins attached"
          value={String(workouts.filter((workout) => workout.context !== null).length)}
          hint="Optional pre-workout context; one session deliberately skipped it."
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
        <section className="surface-card p-5 md:p-6" aria-labelledby="demo-latest-heading">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="eyebrow">Most recent sample session</p>
              <h2 id="demo-latest-heading" className="mt-1 text-xl font-extrabold tracking-tight">
                {latest ? latest.title : "No sample sessions"}
              </h2>
            </div>
            {latest ? (
              <span className="rounded-full border border-line bg-surface-2 px-2.5 py-1 font-mono text-[0.68rem] text-muted">
                {formatDate(latest.startAt, latest.timezone)}
              </span>
            ) : null}
          </div>

          {latest && latestSummary ? (
            <>
              <dl className="mt-4 grid grid-cols-3 gap-2">
                <div className="rounded-lg border border-line bg-bg px-3 py-2.5">
                  <dt className="text-[0.62rem] font-semibold uppercase tracking-wide text-muted">Duration</dt>
                  <dd className="mt-1 font-mono text-sm font-bold">
                    {latestSummary.durationSeconds === null ? "-" : formatSeconds(latestSummary.durationSeconds)}
                  </dd>
                </div>
                <div className="rounded-lg border border-line bg-bg px-3 py-2.5">
                  <dt className="text-[0.62rem] font-semibold uppercase tracking-wide text-muted">Working sets</dt>
                  <dd className="mt-1 font-mono text-sm font-bold">{latestSummary.workingSets}</dd>
                </div>
                <div className="rounded-lg border border-line bg-bg px-3 py-2.5">
                  <dt className="text-[0.62rem] font-semibold uppercase tracking-wide text-muted">Volume load</dt>
                  <dd className="mt-1 font-mono text-sm font-bold">
                    {latestSummary.volumeKg === null ? "-" : `${formatNumber(latestSummary.volumeKg, 0)} kg`}
                  </dd>
                </div>
              </dl>

              <ul className="mt-4 grid gap-2">
                {latest.exercises.map((exercise) => {
                  const working = exercise.sets.filter(
                    (set) => set.completedAt !== null && set.setType === "normal",
                  );
                  return (
                    <li
                      key={exercise.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-bg px-3 py-2.5 text-sm"
                    >
                      <span className="font-semibold">{exercise.snapshot.name}</span>
                      <span className="font-mono text-xs text-muted">
                        {working
                          .slice(0, 3)
                          .map((set) => formatSetResult(set, exercise.snapshot, "kg"))
                          .join("  /  ")}
                      </span>
                    </li>
                  );
                })}
              </ul>

              <div className="mt-4 flex items-start gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2.5 text-xs leading-relaxed text-muted">
                <Moon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-accent" />
                <span>
                  <span className="font-semibold text-ink">Check-in: </span>
                  {checkInSummary(latest.context)}
                </span>
              </div>
            </>
          ) : null}

          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onOpenTab("progress")}
              className={buttonVariants({ variant: "primary", size: "sm" })}
            >
              Explore sample progress <ArrowRight aria-hidden="true" className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => onOpenTab("context")}
              className={buttonVariants({ variant: "secondary", size: "sm" })}
            >
              Open context explorer
            </button>
          </div>
        </section>

        <div className="grid gap-4">
          <section className="surface-card p-5 md:p-6" aria-labelledby="demo-consistency-heading">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="eyebrow">Consistency</p>
                <h2 id="demo-consistency-heading" className="mt-1 text-lg font-bold tracking-tight">
                  Sessions per week
                </h2>
              </div>
              <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.66rem] text-muted">
                {consistency.windowActiveWeeks} of {frequency.length} weeks active
              </span>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-line bg-bg px-3 py-2">
                <dt className="text-[0.6rem] font-semibold uppercase tracking-wide text-muted">
                  Active weeks on record
                </dt>
                <dd className="mt-0.5 font-mono text-base font-bold">{consistency.activeWeeks}</dd>
              </div>
              <div className="rounded-lg border border-line bg-bg px-3 py-2">
                <dt className="text-[0.6rem] font-semibold uppercase tracking-wide text-muted">
                  Current streak
                </dt>
                <dd className="mt-0.5 font-mono text-base font-bold">
                  {consistency.currentStreakWeeks} wk
                </dd>
              </div>
              <div className="rounded-lg border border-line bg-bg px-3 py-2">
                <dt className="text-[0.6rem] font-semibold uppercase tracking-wide text-muted">
                  Longest streak
                </dt>
                <dd className="mt-0.5 font-mono text-base font-bold">
                  {consistency.longestStreakWeeks} wk
                </dd>
              </div>
              <div className="rounded-lg border border-line bg-bg px-3 py-2">
                <dt className="text-[0.6rem] font-semibold uppercase tracking-wide text-muted">
                  Sessions in last {consistency.windowWeeks} wk
                </dt>
                <dd className="mt-0.5 font-mono text-base font-bold">
                  {consistency.windowSessions}
                </dd>
              </div>
            </dl>
            <ol className="mt-4 grid grid-cols-12 gap-1" aria-label="Completed sample sessions per week">
              {frequency.map((point) => {
                const date = new Date(`${point.weekStart}T12:00:00.000Z`);
                const label = new Intl.DateTimeFormat("en", {
                  month: "short",
                  day: "numeric",
                  timeZone: "UTC",
                }).format(date);
                const height = point.count === 0 ? 4 : Math.max(12, Math.round((point.count / maxWeekCount) * 100));
                return (
                  <li
                    key={point.weekStart}
                    className="flex min-w-0 flex-col items-center gap-1"
                    aria-label={`Week of ${label}: ${point.count} completed session${point.count === 1 ? "" : "s"}`}
                    title={`Week of ${label}: ${point.count}`}
                  >
                    <span className="font-mono text-[0.62rem] font-bold">{point.count}</span>
                    <span className="flex h-24 w-full items-end justify-center rounded-md border border-line bg-bg p-0.5">
                      <span
                        className={cn("block w-full rounded-sm", point.count > 0 ? "bg-accent" : "bg-line")}
                        style={{ height: `${height}%` }}
                      />
                    </span>
                  </li>
                );
              })}
            </ol>
            <p className="mt-3 text-xs leading-relaxed text-muted">
              Monday-based weeks in the session timezone. One week has no sessions (travel), so the
              sample block covers {frequency.length} calendar weeks. Week definitions, active-week
              streaks and sample-size labels stay visible; there is no opaque readiness score.
            </p>
          </section>

          <section className="surface-card p-5 md:p-6" aria-labelledby="demo-recent-heading">
            <h2 id="demo-recent-heading" className="text-sm font-bold">
              Recent sessions
            </h2>
            <ul className="mt-3 grid gap-2">
              {sorted.slice(0, 4).map((workout) => {
                const summary = summarizeSession(workout);
                return (
                  <li
                    key={workout.id}
                    className="flex flex-wrap items-center justify-between gap-2 border-b border-line/60 pb-2 text-sm last:border-0 last:pb-0"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{workout.title}</span>
                      <span className="text-xs text-muted">{formatDate(workout.startAt, workout.timezone)}</span>
                    </span>
                    <span className="font-mono text-xs text-muted">
                      {summary.durationSeconds === null ? "-" : formatSeconds(summary.durationSeconds)} /{" "}
                      {summary.workingSets} working sets
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>

      <InsightsPanel
        insights={insights}
        linkWorkouts={false}
        eyebrow="Sample traceable insights"
        heading="Insights from the fictional log"
        description="Every statement below is derived deterministically from the synthetic 33-session block (fictional records only). Each shows its sample size, sample-size label, caveats and supporting sessions — no predictions, composite scores or causal claims."
        className=""
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* History                                                                    */
/* -------------------------------------------------------------------------- */

function DemoHistory({ workouts }: { workouts: AnalyticsWorkout[] }) {
  const [routine, setRoutine] = useState("all");
  const titles = useMemo(
    () => Array.from(new Set(workouts.map((workout) => workout.title))).sort(),
    [workouts],
  );
  const rows = useMemo(() => {
    return workouts
      .filter((workout) => routine === "all" || workout.title === routine)
      .slice()
      .sort((a, b) => b.startAt.localeCompare(a.startAt));
  }, [workouts, routine]);

  return (
    <section className="surface-card p-4 md:p-6" aria-labelledby="demo-history-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Sample history</p>
          <h2 id="demo-history-heading" className="mt-1 text-xl font-extrabold tracking-tight">
            Session log
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
            Every row is a completed, fictional workout. Volume load sums load x reps over completed
            normal working sets only; warm-up, drop and failure sets are excluded.
          </p>
        </div>
        <label className="grid gap-1.5 text-xs font-semibold text-muted">
          Session type
          <select
            aria-label="Filter sample sessions by routine"
            value={routine}
            onChange={(event) => setRoutine(event.target.value)}
            className="field-input sm:w-48"
          >
            <option value="all">All session types</option>
            {titles.map((title) => (
              <option key={title} value={title}>
                {title}
              </option>
            ))}
          </select>
        </label>
      </div>

      <p role="status" className="mt-3 text-xs text-muted">
        Showing {rows.length} of {workouts.length} sample sessions.
      </p>

      <div className="mt-3 overflow-x-auto rounded-lg border border-line">
        <table className="w-full min-w-[820px] text-left text-sm">
          <caption className="sr-only">
            Fictional sample workouts with duration, working sets, volume load and check-in summary
          </caption>
          <thead>
            <tr className="border-b border-line bg-surface-2 text-xs uppercase tracking-wider text-muted">
              <th scope="col" className="px-3 py-2.5 font-semibold">Date</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Session</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Duration</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Exercises</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Working sets</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Volume load</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Check-in</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((workout) => {
              const summary = summarizeSession(workout);
              return (
                <tr key={workout.id} className="border-b border-line/60 last:border-0">
                  <td className="whitespace-nowrap px-3 py-2.5">
                    {formatDate(workout.startAt, workout.timezone)}
                  </td>
                  <td className="px-3 py-2.5 font-semibold">{workout.title}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs">
                    {summary.durationSeconds === null ? "-" : formatSeconds(summary.durationSeconds)}
                  </td>
                  <td className="px-3 py-2.5 font-mono">{summary.exerciseCount}</td>
                  <td className="px-3 py-2.5 font-mono">
                    {summary.workingSets}
                    {summary.totalSets !== summary.completedSets ? (
                      <span className="ml-1 text-xs text-muted">({summary.completedSets} sets done)</span>
                    ) : null}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs">
                    {summary.volumeKg === null ? "-" : `${formatNumber(summary.volumeKg, 0)} kg`}
                  </td>
                  <td className="px-3 py-2.5 text-xs text-muted">{checkInSummary(workout.context)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length === 0 ? (
        <p className="mt-4 rounded-lg border border-line bg-bg px-3.5 py-3 text-sm text-muted">
          No sample sessions match this routine filter.
        </p>
      ) : null}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Progress                                                                   */
/* -------------------------------------------------------------------------- */

function DemoProgress({
  workouts,
  consistency,
}: {
  workouts: AnalyticsWorkout[];
  consistency: TrainingConsistency;
}) {
  const refs = useMemo(() => listExerciseRefs(workouts), [workouts]);
  const defaultKey = refs.find((ref) => ref.exerciseId === "bench")?.key ?? refs[0]?.key ?? "";
  const [selectedKey, setSelectedKey] = useState(defaultKey);
  const selectedRef = refs.find((ref) => ref.key === selectedKey) ?? refs[0] ?? null;
  const activeKey = selectedRef?.key ?? "";
  const progress = selectedRef ? buildExerciseProgress(workouts, activeKey) : null;
  const records = useMemo(() => computePersonalRecords(workouts), [workouts]);
  const durationTrend = useMemo(() => buildSessionDurationTrend(workouts), [workouts]);
  const repeatLoad = useMemo(() => buildRepeatLoadPerformance(workouts), [workouts]);
  const record = records.find((item) => item.key === activeKey) ?? null;

  if (!selectedRef || !progress) {
    return (
      <div className="surface-card p-5 text-sm text-muted">
        No completed sample workouts with working sets are available.
      </div>
    );
  }

  const points = progress.points;
  const e1rmData: ProgressChartDatum[] = points.map((point) => ({
    id: point.workoutId,
    label: formatDate(point.date, point.timezone),
    value: point.e1rm,
    detail: `${point.title} / ${point.workingSetCount} working sets`,
  }));
  const volumeData: ProgressChartDatum[] = points.map((point) => ({
    id: point.workoutId,
    label: formatDate(point.date, point.timezone),
    value: point.volumeKg,
    detail: `${point.title} / ${point.workingSetCount} working sets`,
  }));
  const repsData: ProgressChartDatum[] = points.map((point) => ({
    id: point.workoutId,
    label: formatDate(point.date, point.timezone),
    value: point.totalReps,
    detail: `${point.title}`,
  }));
  const durationData: ProgressChartDatum[] = points.map((point) => ({
    id: point.workoutId,
    label: formatDate(point.date, point.timezone),
    value: point.totalDurationSeconds === null ? null : point.totalDurationSeconds / 60,
    detail: `${point.title}`,
  }));
  const distanceData: ProgressChartDatum[] = points.map((point) => ({
    id: point.workoutId,
    label: formatDate(point.date, point.timezone),
    value: point.totalDistanceM,
    detail: `${point.title}`,
  }));

  const hasE1rm = progress.e1rmUnsupportedReason === null;
  const hasVolume = progress.volumeUnsupportedReason === null;
  const primaryKind =
    selectedRef.snapshot.metric === "load"
      ? "e1rm"
      : ["reps", "weighted_bodyweight", "assisted_bodyweight"].includes(selectedRef.snapshot.metric)
        ? "reps"
        : selectedRef.snapshot.metric === "duration"
          ? "duration"
          : "distance";

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <section className="surface-card min-w-0 p-4 md:p-6" aria-labelledby="demo-progress-heading">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow">Sample progress</p>
            <h2 id="demo-progress-heading" className="mt-1 text-xl font-extrabold tracking-tight">
              Exercise trends
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
              One point per completed workout containing the chosen comparable exercise. Estimated
              1RM uses the Epley formula on working sets of 1-10 reps; it is an estimate, not a
              measured max.
            </p>
          </div>
          <label className="grid gap-1.5 text-xs font-semibold text-muted">
            Exercise
            <select
              aria-label="Demo exercise"
              value={activeKey}
              onChange={(event) => setSelectedKey(event.target.value)}
              className="field-input sm:w-64"
            >
              {refs.map((ref) => (
                <option key={ref.key} value={ref.key}>
                  {ref.name} / {ref.workoutCount} sessions
                </option>
              ))}
            </select>
          </label>
        </div>

        <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-line bg-bg p-3.5">
            <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">Sessions logged</dt>
            <dd className="mt-1 font-mono text-xl font-bold">{progress.sessionCount}</dd>
          </div>
          <div className="rounded-lg border border-line bg-bg p-3.5">
            <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
              Latest estimated 1RM
            </dt>
            <dd className="mt-1 font-mono text-xl font-bold">
              {progress.latestE1rm === null ? "-" : `${formatNumber(progress.latestE1rm, 1)} kg`}
            </dd>
            {!hasE1rm ? (
              <dd className="mt-1 text-[0.68rem] leading-relaxed text-warn">{progress.e1rmUnsupportedReason}</dd>
            ) : null}
          </div>
          <div className="rounded-lg border border-line bg-bg p-3.5">
            <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">Best estimated 1RM</dt>
            <dd className="mt-1 font-mono text-xl font-bold">
              {progress.bestE1rm === null ? "-" : `${formatNumber(progress.bestE1rm, 1)} kg`}
            </dd>
          </div>
          <div className="rounded-lg border border-line bg-bg p-3.5">
            <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">Best working set</dt>
            <dd className="mt-1 font-mono text-sm font-bold">
              {record?.bestSet
                ? formatSetResult(record.bestSet.set, selectedRef.snapshot, "kg")
                : "Not computed"}
            </dd>
          </div>
        </dl>

        <div className="mt-4 grid min-w-0 gap-4 lg:grid-cols-2">
          <div className="min-w-0 rounded-xl border border-line bg-bg p-4">
            <h3 className="flex items-center gap-2 text-sm font-bold">
              <ChartNoAxesColumn aria-hidden="true" className="size-4 text-accent" />
              {primaryKind === "e1rm"
                ? "Estimated 1RM by session (kg)"
                : primaryKind === "reps"
                  ? "Total working-set reps by session"
                  : primaryKind === "duration"
                    ? "Total working-set hold time by session (minutes)"
                    : "Total working-set distance by session (m)"}
            </h3>
            {primaryKind === "e1rm" ? (
              <div className="mt-3">
                <ProgressChart
                  kind="line"
                  data={e1rmData}
                  unit="kg"
                  seriesName="Estimated 1RM"
                  ariaLabel={`Estimated one-repetition maximum per sample session for ${selectedRef.name}. Exact values are in the session table below.`}
                />
              </div>
            ) : primaryKind === "reps" ? (
              <div className="mt-3">
                <ProgressChart
                  kind="bar"
                  data={repsData}
                  unit="reps"
                  seriesName="Total reps"
                  ariaLabel={`Total working-set reps per sample session for ${selectedRef.name}. Exact values are in the session table below.`}
                />
              </div>
            ) : primaryKind === "duration" ? (
              <div className="mt-3">
                <ProgressChart
                  kind="bar"
                  data={durationData}
                  unit="min"
                  seriesName="Hold time"
                  ariaLabel={`Total working-set hold time per sample session for ${selectedRef.name}. Exact values are in the session table below.`}
                />
              </div>
            ) : (
              <div className="mt-3">
                <ProgressChart
                  kind="bar"
                  data={distanceData}
                  unit="m"
                  seriesName="Distance"
                  ariaLabel={`Total working-set distance per sample session for ${selectedRef.name}. Exact values are in the session table below.`}
                />
              </div>
            )}
          </div>

          <div className="min-w-0 rounded-xl border border-line bg-bg p-4">
            <h3 className="flex items-center gap-2 text-sm font-bold">
              <BarChart3 aria-hidden="true" className="size-4 text-accent" />
              Working-set volume load by session (kg)
            </h3>
            {hasVolume ? (
              <div className="mt-3">
                <ProgressChart
                  kind="bar"
                  data={volumeData}
                  unit="kg"
                  seriesName="Volume load"
                  ariaLabel={`Working-set volume load per sample session for ${selectedRef.name}. Exact values are in the session table below.`}
                />
              </div>
            ) : (
              <p className="mt-3 rounded-lg border border-line bg-surface px-3.5 py-3 text-xs leading-relaxed text-muted">
                {progress.volumeUnsupportedReason ?? "Volume load is not computed for this exercise metric."}
              </p>
            )}
          </div>
        </div>

        {record ? (
          <div className="mt-4 rounded-xl border border-line bg-bg p-4 text-xs leading-relaxed text-muted">
            <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink">
              <Trophy aria-hidden="true" className="size-4 text-accent" />
              Personal record summary
              {record.comparabilityNote ? (
                <span className="rounded-full border border-warn/40 bg-warn/10 px-2 py-0.5 text-[0.64rem] font-semibold text-warn">
                  {record.comparabilityNote}
                </span>
              ) : null}
            </p>
            <p className="mt-1.5">
              {record.workingSetCount} working sets and {record.sessionCount} sessions included. Excluded:{" "}
              {record.excludedSetCounts.warmup} warm-up, {record.excludedSetCounts.drop} drop,{" "}
              {record.excludedSetCounts.failure} failure, {record.excludedSetCounts.incomplete} incomplete.
              {record.bestE1rm
                ? ` Best estimated 1RM ${formatNumber(record.bestE1rm.value, 1)} kg on ${formatDate(record.bestE1rm.ref.date, record.bestE1rm.ref.timezone)}.`
                : record.e1rmUnsupportedReason
                  ? ` Estimated 1RM not computed: ${record.e1rmUnsupportedReason}`
                  : ""}
            </p>
          </div>
        ) : null}
      </section>

      <section className="surface-card min-w-0 p-4 md:p-6" aria-labelledby="demo-session-values-heading">
        <h3 id="demo-session-values-heading" className="text-base font-bold tracking-tight">
          Session-by-session values
        </h3>
        <div className="mt-3 overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-[700px] text-left text-sm">
            <caption className="sr-only">
              Sample session values for {selectedRef.name}: estimated 1RM, volume load and best working set
            </caption>
            <thead>
              <tr className="border-b border-line bg-surface-2 text-xs uppercase tracking-wider text-muted">
                <th scope="col" className="px-3 py-2.5 font-semibold">Date</th>
                <th scope="col" className="px-3 py-2.5 font-semibold">Session</th>
                <th scope="col" className="px-3 py-2.5 font-semibold">Working sets</th>
                <th scope="col" className="px-3 py-2.5 font-semibold">e1RM</th>
                <th scope="col" className="px-3 py-2.5 font-semibold">Volume load</th>
                <th scope="col" className="px-3 py-2.5 font-semibold">Best working set</th>
              </tr>
            </thead>
            <tbody>
              {points.map((point) => (
                <tr key={point.workoutId} className="border-b border-line/60 last:border-0">
                  <td className="whitespace-nowrap px-3 py-2.5">
                    {formatDate(point.date, point.timezone)}
                  </td>
                  <td className="px-3 py-2.5 font-medium">{point.title}</td>
                  <td className="px-3 py-2.5 font-mono">{point.workingSetCount}</td>
                  <td className="px-3 py-2.5 font-mono">
                    {point.e1rm === null ? "-" : `${formatNumber(point.e1rm, 1)} kg`}
                  </td>
                  <td className="px-3 py-2.5 font-mono">
                    {point.volumeKg === null ? "-" : `${formatNumber(point.volumeKg, 0)} kg`}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-xs">
                    {point.bestSet
                      ? formatSetResult(
                          {
                            actualLoadKg: point.bestSet.loadKg,
                            actualReps: point.bestSet.reps,
                            actualRpe: point.bestSet.rpe,
                            durationSeconds: point.bestSet.durationSeconds,
                            distanceM: point.bestSet.distanceM,
                          },
                          selectedRef.snapshot,
                          "kg",
                        )
                      : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {progress.e1rmUnsupportedReason ? (
          <p className="mt-3 text-xs leading-relaxed text-muted">{progress.e1rmUnsupportedReason}</p>
        ) : null}
      </section>

      <DurationTrendSection
        trend={durationTrend}
        linkWorkouts={false}
        rangeLabel="All 33 sample sessions"
        className=""
      />

      <ConsistencySection consistency={consistency} className="" />

      <RepeatLoadSection
        performance={repeatLoad}
        units="kg"
        linkWorkouts={false}
        rangeLabel="All 33 sample sessions"
        className=""
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Context explorer                                                           */
/* -------------------------------------------------------------------------- */

function DemoContext({ workouts }: { workouts: AnalyticsWorkout[] }) {
  const refs = useMemo(() => listExerciseRefs(workouts), [workouts]);
  const defaultKey = refs.find((ref) => ref.exerciseId === "bench")?.key ?? refs[0]?.key ?? "";
  const [exerciseKey, setExerciseKey] = useState(defaultKey);
  const [factorId, setFactorId] = useState<FactorId>("sleep_hours");
  const [outcomeId, setOutcomeId] = useState<OutcomeId>("e1rm");

  const selectedRef = refs.find((ref) => ref.key === exerciseKey) ?? refs[0] ?? null;
  const metric = selectedRef?.snapshot.metric ?? "load";
  const validOutcomes = outcomesForMetric(metric);
  const effectiveOutcome: OutcomeId = validOutcomes.some((outcome) => outcome.id === outcomeId)
    ? outcomeId
    : defaultOutcomeByMetric[metric];
  const explorer = selectedRef
    ? buildContextExplorer(workouts, {
        exerciseKey: selectedRef.key,
        factorId,
        outcomeId: effectiveOutcome,
      })
    : null;

  if (!selectedRef || !explorer) {
    return (
      <div className="surface-card p-5 text-sm text-muted">
        No completed sample workouts are available for context comparisons.
      </div>
    );
  }

  const unit = explorer.outcome?.unit ?? "kg";

  return (
    <div className="grid gap-4">
      <section className="surface-card p-4 md:p-6" aria-labelledby="demo-context-heading">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="eyebrow">Sample context explorer</p>
            <h2 id="demo-context-heading" className="mt-1 text-xl font-extrabold tracking-tight">
              Compare sessions by context factor
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
              Pick an exercise, outcome and factor. Each completed workout contributes at most one
              observation. Groups with fewer than 3 observations never show a difference; results are
              descriptive associations in this fictional log, never causal effects.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-2.5 py-1 text-[0.68rem] font-semibold text-muted">
            <FlaskConical aria-hidden="true" className="size-3.5 text-accent" />
            Observational / descriptive only
          </span>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <label className="grid gap-1.5 text-xs font-semibold text-muted">
            Exercise
            <select
              aria-label="Context demo exercise"
              value={selectedRef.key}
              onChange={(event) => setExerciseKey(event.target.value)}
              className="field-input"
            >
              {refs.map((ref) => (
                <option key={ref.key} value={ref.key}>
                  {ref.name} / {ref.workoutCount} sessions
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-xs font-semibold text-muted">
            Context factor
            <select
              aria-label="Demo context factor"
              value={factorId}
              onChange={(event) => setFactorId(event.target.value as FactorId)}
              className="field-input"
            >
              {contextFactors.map((factor) => (
                <option key={factor.id} value={factor.id}>
                  {factor.label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-xs font-semibold text-muted">
            Outcome
            <select
              aria-label="Demo outcome"
              value={effectiveOutcome}
              onChange={(event) => setOutcomeId(event.target.value as OutcomeId)}
              className="field-input"
            >
              {validOutcomes.map((outcome) => (
                <option key={outcome.id} value={outcome.id}>
                  {outcome.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-4 rounded-lg border border-line bg-bg px-3.5 py-3 text-xs leading-relaxed text-muted">
          <p>
            <span className="font-semibold text-ink">{explorer.factor.label}:</span>{" "}
            {explorer.factor.description} Groups: &ldquo;{explorer.factor.groups[0]}&rdquo; vs &ldquo;
            {explorer.factor.groups[1]}&rdquo;.
          </p>
          {explorer.outcome ? (
            <p className="mt-1">
              <span className="font-semibold text-ink">Outcome / {explorer.outcome.label}:</span>{" "}
              {explorer.outcome.description}
            </p>
          ) : null}
          <p className="mt-1">
            {explorer.totalCompletedWorkouts} completed sessions / {explorer.workoutsWithExercise} contain{" "}
            {explorer.exerciseName ?? "this exercise"} / {explorer.eligibleObservations} eligible observation
            {explorer.eligibleObservations === 1 ? "" : "s"} / {explorer.missingContext} missing factor
            value{explorer.missingContext === 1 ? "" : "s"} kept outside both groups /{" "}
            {explorer.excludedWorkouts} excluded for filters or unavailable outcome.
          </p>
        </div>

        {!explorer.supported ? (
          <p className="mt-4 rounded-lg border border-line bg-bg px-3.5 py-3 text-sm text-muted">
            {explorer.unsupportedReason ?? "This outcome is not supported for this exercise."}
          </p>
        ) : (
          <>
            <div className="mt-4 grid gap-4 lg:grid-cols-[1.25fr_0.75fr]">
              <div className="grid gap-4 sm:grid-cols-2">
                {explorer.groups.map((group) => (
                  <article key={group.label} className="rounded-xl border border-line bg-bg p-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold">{group.label}</h3>
                      <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.68rem] font-semibold text-muted">
                        n = {group.n}
                      </span>
                    </div>
                    <p className="mt-3 font-mono text-2xl font-extrabold tracking-tight">
                      {group.median === null ? "-" : formatMetricValue(group.median, unit)}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      Median / IQR{" "}
                      {group.iqr === null
                        ? "needs at least 4 observations"
                        : `${formatMetricValue(group.iqr[0], unit)} to ${formatMetricValue(group.iqr[1], unit)}`}
                    </p>
                  </article>
                ))}

                <div className="rounded-xl border border-line bg-bg p-4 sm:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold">Group 1 minus Group 2</h3>
                    <StatusBadge status={explorer.status} />
                  </div>
                  {explorer.difference === null ? (
                    <p className="mt-2 text-sm leading-relaxed text-muted">
                      No difference is shown because at least one group has fewer than 3 observations.
                      Treat this as insufficient data rather than a zero effect.
                    </p>
                  ) : (
                    <div className="mt-2">
                      <p className="font-mono text-2xl font-bold">
                        {explorer.difference > 0 ? "+" : ""}
                        {formatMetricValue(explorer.difference, unit)}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-muted">
                        Median difference ({explorer.groups[0].label} minus {explorer.groups[1].label}).
                        {explorer.differencePercent !== null && explorer.differenceDenominatorLabel
                          ? ` ${explorer.difference > 0 ? "+" : ""}${formatNumber(explorer.differencePercent, 1)}% relative to the ${explorer.differenceDenominatorLabel} median.`
                          : ""}{" "}
                        {explorer.status === "Exploratory comparison"
                          ? "Small sample / exploratory only; do not treat this as a stable effect."
                          : "Descriptive association only / not evidence that the factor caused the difference."}
                      </p>
                    </div>
                  )}
                  {explorer.missingContext > 0 ? (
                    <p className="mt-2 text-xs text-muted">
                      {explorer.missingContext} eligible observation
                      {explorer.missingContext === 1 ? " has" : "s have"} missing or prefer-not-to-say
                      context for this factor and {explorer.missingContext === 1 ? "is" : "are"} excluded
                      from both group statistics.
                    </p>
                  ) : null}
                </div>
              </div>

              <aside className="rounded-xl border border-line bg-bg p-4" aria-labelledby="demo-caveats-heading">
                <h3 id="demo-caveats-heading" className="flex items-center gap-2 text-sm font-bold">
                  <Info aria-hidden="true" className="size-4 text-accent" />
                  Caveats and interpretation
                </h3>
                <ul className="mt-2.5 grid gap-2 text-xs leading-relaxed text-muted">
                  {explorer.caveats.map((caveat) => (
                    <li key={caveat} className="flex items-start gap-2">
                      <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" />
                      <span>{caveat}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-4 grid gap-1.5 text-[0.68rem] leading-relaxed text-muted">
                  <p>
                    <span className="font-semibold text-ink">Thresholds:</span> fewer than 3 per group =
                    insufficient; 3-7 = exploratory; 8+ = descriptive.
                  </p>
                  <p>
                    <span className="font-semibold text-ink">Unknown vs zero:</span> missing values are
                    never guessed as zero, no caffeine or good sleep.
                  </p>
                </div>
              </aside>
            </div>

            <details className="mt-4 rounded-xl border border-line bg-bg p-4">
              <summary className="cursor-pointer text-sm font-bold">
                Source sample sessions ({explorer.rows.length})
              </summary>
              {explorer.rows.length === 0 ? (
                <p className="mt-3 text-sm text-muted">
                  No eligible observations for this exercise, factor and outcome in the sample block.
                </p>
              ) : (
                <div className="mt-3 overflow-x-auto rounded-lg border border-line">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <caption className="sr-only">
                      Sample source sessions for {explorer.exerciseName}, factor {explorer.factor.label},
                      outcome {explorer.outcome?.label}
                    </caption>
                    <thead>
                      <tr className="border-b border-line bg-surface-2 text-xs uppercase tracking-wider text-muted">
                        <th scope="col" className="px-3 py-2.5 font-semibold">Date</th>
                        <th scope="col" className="px-3 py-2.5 font-semibold">Session</th>
                        <th scope="col" className="px-3 py-2.5 font-semibold">Outcome</th>
                        <th scope="col" className="px-3 py-2.5 font-semibold">{explorer.factor.label}</th>
                        <th scope="col" className="px-3 py-2.5 font-semibold">Group</th>
                        <th scope="col" className="px-3 py-2.5 font-semibold">Sets used</th>
                      </tr>
                    </thead>
                    <tbody>
                      {explorer.rows.map((row) => (
                        <tr key={row.workoutId} className="border-b border-line/60 last:border-0">
                          <td className="whitespace-nowrap px-3 py-2.5">
                            {formatDate(row.date, row.timezone)}
                          </td>
                          <td className="px-3 py-2.5 font-medium">{row.title}</td>
                          <td className="whitespace-nowrap px-3 py-2.5 font-mono">
                            {formatMetricValue(row.value, unit)}
                          </td>
                          <td className="px-3 py-2.5 text-xs">{factorDetail(row, factorId)}</td>
                          <td className="px-3 py-2.5 text-xs">
                            {row.group === null ? (
                              <span className="text-warn">Unknown</span>
                            ) : (
                              row.groupLabel
                            )}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-xs">{row.workingSetCountUsed}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </details>
          </>
        )}
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Shell                                                                      */
/* -------------------------------------------------------------------------- */

export function DemoExplorer({
  workouts,
  demoNowIso,
  weekCount,
}: {
  workouts: AnalyticsWorkout[];
  demoNowIso: string;
  weekCount: number;
}) {
  const baseId = useId();
  const [tab, setTab] = useState<TabId>("today");
  const consistency = useMemo(
    () =>
      buildTrainingConsistency(workouts, workouts[0]?.timezone ?? "Europe/Prague", {
        now: new Date(demoNowIso),
        windowWeeks: weekCount,
      }),
    [workouts, weekCount, demoNowIso],
  );

  return (
    <div>
      <div
        role="tablist"
        aria-label="Synthetic demo views"
        className="flex flex-wrap gap-1.5 rounded-xl border border-line bg-surface p-1.5"
      >
        {TABS.map((item) => {
          const Icon = item.icon;
          const selected = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`${baseId}-tab-${item.id}`}
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${item.id}`}
              onClick={() => setTab(item.id)}
              className={cn(
                "flex min-h-10 items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors",
                selected
                  ? "bg-accent-soft text-accent"
                  : "text-muted hover:bg-surface-2 hover:text-ink",
              )}
            >
              <Icon aria-hidden="true" className="size-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={`${baseId}-panel-${tab}`}
        aria-labelledby={`${baseId}-tab-${tab}`}
        className="mt-4"
      >
        {tab === "today" ? (
          <DemoToday
            workouts={workouts}
            consistency={consistency}
            demoNowIso={demoNowIso}
            onOpenTab={setTab}
          />
        ) : tab === "history" ? (
          <DemoHistory workouts={workouts} />
        ) : tab === "progress" ? (
          <DemoProgress workouts={workouts} consistency={consistency} />
        ) : (
          <DemoContext workouts={workouts} />
        )}
      </div>

      <div className="mt-6 flex flex-col items-start justify-between gap-4 rounded-xl border border-accent/30 bg-accent-soft p-5 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-lg font-bold tracking-tight">Track your own training</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Sample records are shared, fictional and never mixed with an account. Create an account
            to build routines, log real workouts and explore your own context.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/sign-up" className={buttonVariants({ variant: "primary" })}>
            Create account <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
          <Link href="/sign-in" className={buttonVariants({ variant: "secondary" })}>
            Sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
