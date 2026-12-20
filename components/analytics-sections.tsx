import Link from "next/link";
import {
  CalendarDays,
  ChevronDown,
  Clock,
  Info,
  Repeat,
} from "lucide-react";
import { ProgressChart, type ProgressChartDatum } from "@/components/progress-chart";
import { SampleTierBadge } from "@/components/insights-panel";
import type {
  RepeatLoadGroup,
  RepeatLoadPerformance,
  SessionDurationTrend,
  TrainingConsistency,
} from "@/lib/analytics/insights";
import type { Units } from "@/lib/types";
import { formatDate, formatNumber, fromKg } from "@/lib/utils";
import { formatSeconds } from "@/lib/workouts/format";

function formatLoad(kg: number, units: Units, digits = 1): string {
  return `${formatNumber(fromKg(kg, units), digits)} ${units}`;
}

function signed(value: number, digits = 1): string {
  const rounded = Number(value.toFixed(digits));
  const sign = rounded > 0 ? "+" : rounded < 0 ? "-" : "";
  return `${sign}${formatNumber(Math.abs(rounded), digits)}`;
}

function weekLabel(weekStart: string): string {
  const date = new Date(`${weekStart}T12:00:00.000Z`);
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/* -------------------------------------------------------------------------- */
/* Session duration trend                                                     */
/* -------------------------------------------------------------------------- */

export function DurationTrendSection({
  trend,
  linkWorkouts = true,
  rangeLabel = "All time",
  className = "mt-5",
}: {
  trend: SessionDurationTrend;
  linkWorkouts?: boolean;
  rangeLabel?: string;
  className?: string;
}) {
  const chartData: ProgressChartDatum[] = trend.points.map((point) => ({
    id: point.workoutId,
    label: formatDate(point.startAt, point.timezone),
    value: Math.round((point.durationSeconds / 60) * 10) / 10,
    detail: point.title,
  }));

  return (
    <section className={`${className} min-w-0`} aria-labelledby="duration-trend-heading">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <p className="eyebrow flex items-center gap-1.5">
            <Clock aria-hidden="true" className="size-3.5 text-accent" />
            Completed sessions
          </p>
          <h2 id="duration-trend-heading" className="mt-1 text-xl font-extrabold tracking-tight">
            Session duration trend
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
            Recorded start-to-end duration per completed workout · {rangeLabel} · rounded to minutes ·
            active drafts and abandoned workouts excluded.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-full border border-line bg-surface-2 px-2.5 py-1 font-mono text-[0.68rem] text-muted">
            n = {trend.n}
          </span>
          <SampleTierBadge tier={trend.status} label={trend.statusLabel} />
        </div>
      </div>

      {trend.n === 0 ? (
        <div className="surface-card mt-4 p-5 text-sm leading-relaxed text-muted">
          No completed sessions in this range yet. Finish a workout to record its duration.
        </div>
      ) : (
        <div className="surface-card mt-4 min-w-0 p-4 md:p-5">
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-lg border border-line bg-bg p-3.5">
              <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
                Median duration
              </dt>
              <dd className="mt-1 font-mono text-xl font-bold">
                {trend.medianSeconds === null ? "—" : formatSeconds(trend.medianSeconds)}
              </dd>
            </div>
            <div className="rounded-lg border border-line bg-bg p-3.5">
              <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
                Shortest
              </dt>
              <dd className="mt-1 font-mono text-xl font-bold">
                {trend.shortestSeconds === null ? "—" : formatSeconds(trend.shortestSeconds)}
              </dd>
            </div>
            <div className="rounded-lg border border-line bg-bg p-3.5">
              <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
                Longest
              </dt>
              <dd className="mt-1 font-mono text-xl font-bold">
                {trend.longestSeconds === null ? "—" : formatSeconds(trend.longestSeconds)}
              </dd>
            </div>
            <div className="rounded-lg border border-line bg-bg p-3.5">
              <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
                Sessions included
              </dt>
              <dd className="mt-1 font-mono text-xl font-bold">{trend.n}</dd>
            </div>
          </dl>

          {trend.status === "insufficient" ? (
            <p className="mt-3 flex items-start gap-2 rounded-lg border border-line bg-bg px-3 py-2.5 text-xs leading-relaxed text-muted">
              <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              <span>
                Fewer than 3 completed sessions in this range: values are shown as raw observations,
                not as an established pattern.
              </span>
            </p>
          ) : null}

          <div className="mt-4 min-w-0">
            <ProgressChart
              kind="line"
              data={chartData}
              unit="min"
              seriesName="Session duration"
              ariaLabel={`Session duration in minutes across ${trend.n} completed sessions. Exact durations are listed in the table in this section.`}
            />
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[460px] text-left text-sm">
              <caption className="sr-only">
                Session duration in minutes for each completed session ({rangeLabel})
              </caption>
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-wider text-muted">
                  <th scope="col" className="px-2 py-2 font-semibold">Date</th>
                  <th scope="col" className="px-2 py-2 font-semibold">Session</th>
                  <th scope="col" className="px-2 py-2 text-right font-semibold">Duration</th>
                </tr>
              </thead>
              <tbody>
                {trend.points.map((point) => (
                  <tr key={point.workoutId} className="border-b border-line/60">
                    <td className="whitespace-nowrap px-2 py-2.5">
                      {formatDate(point.startAt, point.timezone)}
                    </td>
                    <td className="px-2 py-2.5">
                      {linkWorkouts ? (
                        <Link
                          href={`/workouts/${point.workoutId}`}
                          className="font-medium underline-offset-2 hover:text-accent hover:underline"
                        >
                          {point.title}
                        </Link>
                      ) : (
                        <span className="font-medium">{point.title}</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2.5 text-right font-mono">
                      {formatSeconds(point.durationSeconds)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="mt-4 grid gap-1.5 text-xs leading-relaxed text-muted">
            {trend.caveats.map((caveat) => (
              <li key={caveat} className="flex items-start gap-1.5">
                <Info aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                <span>{caveat}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Training consistency                                                       */
/* -------------------------------------------------------------------------- */

export function ConsistencySection({
  consistency,
  className = "mt-5",
}: {
  consistency: TrainingConsistency;
  className?: string;
}) {
  const maxCount = Math.max(...consistency.windowPoints.map((point) => point.count), 1);
  const points = consistency.windowPoints;

  return (
    <section className={`${className} min-w-0`} aria-labelledby="consistency-heading">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <p className="eyebrow flex items-center gap-1.5">
            <CalendarDays aria-hidden="true" className="size-3.5 text-accent" />
            Weekly frequency
          </p>
          <h2 id="consistency-heading" className="mt-1 text-xl font-extrabold tracking-tight">
            Training consistency
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
            Completed sessions per Monday-based week in the session timezone. Only completed workouts
            count; there is no composite readiness score.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-full border border-line bg-surface-2 px-2.5 py-1 font-mono text-[0.68rem] text-muted">
            {consistency.windowSessions} in last {consistency.windowWeeks} weeks
          </span>
          <SampleTierBadge tier={consistency.status} label={consistency.statusLabel} />
        </div>
      </div>

      <div className="surface-card mt-4 min-w-0 p-4 md:p-5">
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-lg border border-line bg-bg p-3.5">
            <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
              Sessions in last {consistency.windowWeeks} weeks
            </dt>
            <dd className="mt-1 font-mono text-xl font-bold">{consistency.windowSessions}</dd>
            <dd className="mt-0.5 text-xs text-muted">
              {consistency.windowActiveWeeks} of {consistency.windowWeeks} weeks active
            </dd>
          </div>
          <div className="rounded-lg border border-line bg-bg p-3.5">
            <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
              Active weeks on record
            </dt>
            <dd className="mt-1 font-mono text-xl font-bold">{consistency.activeWeeks}</dd>
            <dd className="mt-0.5 text-xs text-muted">
              {consistency.totalSessions} completed session
              {consistency.totalSessions === 1 ? "" : "s"}
            </dd>
          </div>
          <div className="rounded-lg border border-line bg-bg p-3.5">
            <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
              Current streak
            </dt>
            <dd className="mt-1 font-mono text-xl font-bold">
              {consistency.currentStreakWeeks} wk
            </dd>
            <dd className="mt-0.5 text-xs text-muted">Consecutive active weeks</dd>
          </div>
          <div className="rounded-lg border border-line bg-bg p-3.5">
            <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
              Longest streak
            </dt>
            <dd className="mt-1 font-mono text-xl font-bold">
              {consistency.longestStreakWeeks} wk
            </dd>
            <dd className="mt-0.5 text-xs text-muted">Across all recorded history</dd>
          </div>
        </dl>

        {consistency.totalSessions === 0 ? (
          <p className="mt-4 rounded-lg border border-dashed border-line bg-bg px-3.5 py-3 text-sm text-muted">
            No completed sessions yet. Weekly counts and streaks appear after you finish a workout.
          </p>
        ) : (
          <ol
            className="mt-5 grid gap-1 sm:gap-2"
            style={{ gridTemplateColumns: `repeat(${Math.max(points.length, 1)}, minmax(0, 1fr))` }}
            aria-label="Completed sessions per Monday-based week"
          >
            {points.map((point) => {
              const label = weekLabel(point.weekStart);
              const height =
                point.count === 0 ? 4 : Math.max(10, Math.round((point.count / maxCount) * 100));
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
                  <span className="whitespace-nowrap text-center text-[0.58rem] leading-tight text-muted sm:text-[0.66rem]">
                    {label}
                  </span>
                </li>
              );
            })}
          </ol>
        )}

        <details className="group mt-4 rounded-lg border border-line bg-bg">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-ink [&::-webkit-details-marker]:hidden">
            <span>Per-week counts and definitions</span>
            <ChevronDown
              aria-hidden="true"
              className="size-4 shrink-0 text-muted transition group-open:rotate-180"
            />
          </summary>
          <div className="border-t border-line p-3">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[260px] text-left text-sm">
                <caption className="sr-only">
                  Completed sessions per Monday-based week for the last {consistency.windowWeeks} weeks
                </caption>
                <thead>
                  <tr className="border-b border-line text-xs uppercase tracking-wider text-muted">
                    <th scope="col" className="px-2 py-2 font-semibold">Week starting (Mon)</th>
                    <th scope="col" className="px-2 py-2 text-right font-semibold">Completed sessions</th>
                  </tr>
                </thead>
                <tbody>
                  {points.map((point) => (
                    <tr key={point.weekStart} className="border-b border-line/60">
                      <td className="whitespace-nowrap px-2 py-2 font-mono text-xs">{point.weekStart}</td>
                      <td className="px-2 py-2 text-right font-mono">{point.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="mt-3 grid gap-1.5 text-xs leading-relaxed text-muted">
              {consistency.definitions.map((definition) => (
                <li key={definition} className="flex items-start gap-1.5">
                  <Info aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                  <span>{definition}</span>
                </li>
              ))}
            </ul>
          </div>
        </details>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Repeat-load rep performance                                                */
/* -------------------------------------------------------------------------- */

function RepeatLoadGroupCard({
  group,
  units,
  linkWorkouts,
}: {
  group: RepeatLoadGroup;
  units: Units;
  linkWorkouts: boolean;
}) {
  const hasComparison = group.earliest !== null && group.latest !== null && group.repChange !== null;
  return (
    <details className="group rounded-lg border border-line bg-bg">
      <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-bold">{formatLoad(group.loadKg, units)}</span>
          <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.66rem] text-muted">
            n = {group.n}
          </span>
          <SampleTierBadge tier={group.status} label={group.statusLabel} />
        </span>
        <span className="flex items-center gap-2 text-xs text-muted">
          {hasComparison && group.earliest && group.latest ? (
            <span>
              {group.earliest.bestReps} → {group.latest.bestReps} reps ({signed(group.repChange ?? 0)})
            </span>
          ) : (
            <span>Latest vs earliest needs at least 3 sessions at this load</span>
          )}
          <ChevronDown
            aria-hidden="true"
            className="size-4 shrink-0 text-muted transition group-open:rotate-180"
          />
        </span>
      </summary>
      <div className="border-t border-line p-3">
        {hasComparison && group.earliest && group.latest ? (
          <p className="text-xs leading-relaxed text-muted">
            <span className="font-semibold text-ink">Earliest:</span>{" "}
            {formatDate(group.earliest.startAt, group.earliest.timezone)} · {group.earliest.bestReps} reps.{" "}
            <span className="font-semibold text-ink">Latest:</span>{" "}
            {formatDate(group.latest.startAt, group.latest.timezone)} · {group.latest.bestReps} reps.{" "}
            <span className="font-semibold text-ink">Change:</span>{" "}
            {signed(group.repChange ?? 0)} reps
            {group.percentChange === null ? "" : ` (${signed(group.percentChange)}%)`}.
          </p>
        ) : (
          <p className="text-xs leading-relaxed text-muted">
            {group.n} session{group.n === 1 ? "" : "s"} at this exact load so far. Earliest vs latest is
            withheld until at least 3 sessions have an observation at this load.
          </p>
        )}
        <ol className="mt-2.5 grid gap-1.5">
          {group.observations.map((observation) => (
            <li
              key={observation.workoutId}
              className="flex flex-wrap items-start justify-between gap-x-3 gap-y-0.5 border-b border-line/60 pb-1.5 text-xs last:border-0 last:pb-0"
            >
              <span className="min-w-0">
                {linkWorkouts ? (
                  <Link
                    href={`/workouts/${observation.workoutId}`}
                    className="font-semibold underline-offset-2 hover:text-accent hover:underline"
                  >
                    {observation.title}
                  </Link>
                ) : (
                  <span className="font-semibold">{observation.title}</span>
                )}
                <span className="ml-2 text-muted">
                  {formatDate(observation.startAt, observation.timezone)} ·{" "}
                  {observation.setCount} working set{observation.setCount === 1 ? "" : "s"} at this load
                </span>
              </span>
              <span className="whitespace-nowrap font-mono font-bold">
                {observation.bestReps} reps
              </span>
            </li>
          ))}
        </ol>
      </div>
    </details>
  );
}

export function RepeatLoadSection({
  performance,
  units,
  linkWorkouts = true,
  rangeLabel = "All time",
  className = "mt-5",
}: {
  performance: RepeatLoadPerformance;
  units: Units;
  linkWorkouts?: boolean;
  rangeLabel?: string;
  className?: string;
}) {
  const byExercise = new Map<string, RepeatLoadGroup[]>();
  for (const group of performance.groups) {
    const list = byExercise.get(group.exerciseKey) ?? [];
    list.push(group);
    byExercise.set(group.exerciseKey, list);
  }

  return (
    <section className={`${className} min-w-0`} aria-labelledby="repeat-load-heading">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <p className="eyebrow flex items-center gap-1.5">
            <Repeat aria-hidden="true" className="size-3.5 text-accent" />
            Same load, comparable reps
          </p>
          <h2 id="repeat-load-heading" className="mt-1 text-xl font-extrabold tracking-tight">
            Repeat-load rep performance
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
            Working-set reps grouped by exact recorded load for weighted exercises · one observation
            per workout at each load · {rangeLabel} · latest vs earliest shown only with at least 3
            sessions at that load.
          </p>
        </div>
      </div>

      {performance.groups.length === 0 ? (
        <div className="surface-card mt-4 p-5 text-sm leading-relaxed text-muted">
          No repeat-load rep observations in this range yet. Log completed working sets with load and
          reps to compare reps at the same recorded weight across sessions.
        </div>
      ) : (
        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          {[...byExercise.entries()].map(([exerciseKey, groups]) => {
            const first = groups[0];
            const convention = first.snapshot.convention;
            return (
              <article key={exerciseKey} className="surface-card min-w-0 p-4 md:p-5">
                <header className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold tracking-tight">{first.exerciseName}</h3>
                    <p className="mt-0.5 text-xs text-muted">
                      {first.snapshot.metric.replaceAll("_", " ")}
                      {convention ? ` · ${convention.replaceAll("_", " ")}` : " · convention unknown"} ·{" "}
                      {groups.reduce((sum, group) => sum + group.n, 0)} session observations
                    </p>
                  </div>
                </header>
                <div className="mt-3 grid gap-2">
                  {groups.map((group) => (
                    <RepeatLoadGroupCard
                      key={group.key}
                      group={group}
                      units={units}
                      linkWorkouts={linkWorkouts}
                    />
                  ))}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ul className="mt-4 grid gap-1.5 text-xs leading-relaxed text-muted">
        {performance.caveats.map((caveat) => (
          <li key={caveat} className="flex items-start gap-1.5">
            <Info aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
            <span>{caveat}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
