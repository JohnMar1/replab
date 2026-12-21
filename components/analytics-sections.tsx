import Link from "next/link";
import {
  BarChart3,
  CalendarDays,
  ChartNoAxesColumn,
  Clock3,
  Info,
  Repeat2,
  Timer,
} from "lucide-react";
import { ProgressChart, type ProgressChartDatum } from "@/components/progress-chart";
import { InsightStatusBadge } from "@/components/insights-panel";
import {
  describeSeconds,
  type DurationTrendResult,
  type RepeatLoadResult,
  type TrainingConsistencyResult,
} from "@/lib/analytics/insights";
import type { MuscleExposureResult } from "@/lib/analytics/muscle-exposure";
import type { Units } from "@/lib/types";
import { formatDate, formatNumber, fromKg } from "@/lib/utils";
import { formatSeconds } from "@/lib/workouts/format";

/* -------------------------------------------------------------------------- */
/* Session duration trend                                                     */
/* -------------------------------------------------------------------------- */

export function DurationTrendSection({
  trend,
  idPrefix = "duration",
  linkWorkouts = true,
}: {
  trend: DurationTrendResult;
  idPrefix?: string;
  linkWorkouts?: boolean;
}) {
  const headingId = `${idPrefix}-heading`;
  const chartData: ProgressChartDatum[] = trend.points.map((point) => ({
    id: point.workoutId,
    label: formatDate(point.date, point.timezone),
    value: point.durationSeconds / 60,
    detail: `${point.title} · ${describeSeconds(point.durationSeconds)}`,
  }));

  return (
    <section className="surface-card min-w-0 p-4 md:p-5" aria-labelledby={headingId}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="eyebrow flex items-center gap-2">
            <Timer aria-hidden="true" className="size-3.5" />
            Session duration
          </p>
          <h2 id={headingId} className="mt-1 flex items-center gap-2 text-lg font-bold tracking-tight">
            <Clock3 aria-hidden="true" className="size-4 text-accent" />
            Duration trend
          </h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted">
            Completed sessions only · {trend.rangeLabel} · abandoned sessions excluded
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <InsightStatusBadge tier={trend.tier} label={trend.tierLabel} />
          <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.66rem] text-muted">
            n = {trend.count}
          </span>
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-lg border border-line bg-bg px-3 py-2.5">
          <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">Sessions</dt>
          <dd className="mt-1 font-mono text-xl font-bold">{trend.count}</dd>
        </div>
        <div className="rounded-lg border border-line bg-bg px-3 py-2.5">
          <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">Median</dt>
          <dd className="mt-1 font-mono text-xl font-bold">
            {trend.medianSeconds === null ? "—" : describeSeconds(trend.medianSeconds)}
          </dd>
        </div>
        <div className="rounded-lg border border-line bg-bg px-3 py-2.5">
          <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">Shortest</dt>
          <dd className="mt-1 font-mono text-xl font-bold">
            {trend.shortestSeconds === null ? "—" : describeSeconds(trend.shortestSeconds)}
          </dd>
        </div>
        <div className="rounded-lg border border-line bg-bg px-3 py-2.5">
          <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">Longest</dt>
          <dd className="mt-1 font-mono text-xl font-bold">
            {trend.longestSeconds === null ? "—" : describeSeconds(trend.longestSeconds)}
          </dd>
        </div>
      </dl>

      {trend.count === 0 ? (
        <p className="mt-4 rounded-lg border border-line bg-bg px-3.5 py-3 text-sm leading-relaxed text-muted">
          No completed sessions with a recorded duration in the {trend.rangeLabel.toLowerCase()}. Finish a
          workout or widen the date range to see the trend.
        </p>
      ) : (
        <>
          <div className="mt-4 min-w-0">
            <ProgressChart
              kind="line"
              data={chartData}
              unit="min"
              seriesName="Session duration"
              ariaLabel={`Session duration in minutes across ${trend.count} completed sessions. Exact values are listed in the accessible table below.`}
            />
          </div>

          <div className="mt-4 overflow-x-auto rounded-lg border border-line">
            <table className="w-full min-w-[420px] text-left text-sm">
              <caption className="sr-only">
                Session duration for completed workouts in the {trend.rangeLabel.toLowerCase()}
              </caption>
              <thead>
                <tr className="border-b border-line bg-surface-2 text-xs uppercase tracking-wider text-muted">
                  <th scope="col" className="px-3 py-2 font-semibold">Date</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Session</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Duration</th>
                </tr>
              </thead>
              <tbody>
                {trend.points.map((point) => (
                  <tr key={point.workoutId} className="border-b border-line/60 last:border-0">
                    <td className="whitespace-nowrap px-3 py-2">
                      {formatDate(point.date, point.timezone)}
                    </td>
                    <td className="px-3 py-2 font-medium">
                      {linkWorkouts ? (
                        <Link
                          href={`/workouts/${point.workoutId}`}
                          className="underline-offset-2 hover:text-accent hover:underline"
                        >
                          {point.title}
                        </Link>
                      ) : (
                        point.title
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-mono">
                      {describeSeconds(point.durationSeconds)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {trend.excludedAbandoned > 0 || trend.excludedMissingDuration > 0 ? (
        <p className="mt-2.5 text-xs text-muted">
          {trend.excludedAbandoned} abandoned session{trend.excludedAbandoned === 1 ? "" : "s"} excluded
          {trend.excludedMissingDuration > 0
            ? ` · ${trend.excludedMissingDuration} session${trend.excludedMissingDuration === 1 ? "" : "s"} without a recorded finish time kept unknown`
            : ""}
          .
        </p>
      ) : null}

      <ul className="mt-2.5 grid gap-1 text-[0.68rem] leading-relaxed text-muted">
        {trend.caveats.map((caveat) => (
          <li key={caveat} className="flex items-start gap-1.5">
            <span aria-hidden="true" className="mt-1.5 size-1 shrink-0 rounded-full bg-muted" />
            <span>{caveat}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Muscle-group training exposure                                             */
/* -------------------------------------------------------------------------- */

export function MuscleExposureSection({ result }: { result: MuscleExposureResult }) {
  const maxAverage = Math.max(...result.groups.map((group) => group.averagePerWeek), 1);
  const maxWeekly = Math.max(
    ...result.weeks.flatMap((week) => Object.values(week.values)),
    1,
  );

  return (
    <section className="surface-card mt-5 min-w-0 p-4 md:p-5" aria-labelledby="muscle-exposure-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="eyebrow">Training distribution</p>
          <h2 id="muscle-exposure-heading" className="mt-1 text-lg font-bold tracking-tight">
            Muscle-group set exposure
          </h2>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-muted">
            Completed normal working sets across the last {result.weeks.length} Monday-based weeks.
            Primary muscle groups count as 1 set-equivalent and secondary groups as 0.5. This is a
            catalog-based tracking heuristic, not a training target or measure of physiological stimulus.
          </p>
        </div>
        <span className="rounded-full border border-line bg-surface-2 px-2.5 py-1 text-xs font-semibold text-muted">
          {result.unmappedWorkingSets} unmapped working sets
        </span>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {result.groups.map((group) => (
          <article key={group.name} className="rounded-lg border border-line bg-bg px-3 py-2.5">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-sm font-semibold">{group.name}</h3>
              <span className="font-mono text-sm font-bold">
                {formatNumber(group.averagePerWeek, 1)}
                <span className="ml-1 text-[0.65rem] font-normal text-muted">eq/wk</span>
              </span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
              <div
                className="h-full rounded-full bg-accent"
                style={{ width: `${Math.min(100, (group.averagePerWeek / maxAverage) * 100)}%` }}
              />
            </div>
            <p className="mt-2 text-[0.68rem] text-muted">
              {formatNumber(group.primarySetEquivalents, 1)} primary ·{" "}
              {formatNumber(group.secondarySetEquivalents, 1)} secondary equivalent ·{" "}
              {group.sessions} sessions
              {group.lastTrainedDate ? ` · last ${group.lastTrainedDate}` : ""}
            </p>
          </article>
        ))}
      </div>

      {result.unmappedWorkingSets > 0 ? (
        <p className="mt-3 text-xs leading-relaxed text-muted">
          Some working sets use exercises without muscle-group catalog metadata. They are excluded from
          these group totals rather than guessed. Add or edit the exercise catalog mapping to include them.
        </p>
      ) : null}

      <details className="mt-4 rounded-lg border border-line px-3 py-2">
        <summary className="cursor-pointer text-xs font-semibold">
          Weekly exposure detail · {result.weeks.length} weeks
        </summary>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-xs">
            <caption className="sr-only">
              Weekly muscle-group set-equivalents. Primary muscle sets count as one and secondary sets as one half.
            </caption>
            <thead>
              <tr className="text-muted">
                <th scope="col" className="sticky left-0 bg-surface py-2 pr-3">Muscle group</th>
                {result.weeks.map((week) => (
                  <th scope="col" key={week.weekStart} className="px-1 py-2 text-center">
                    {week.weekStart.slice(5)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.groups.map((group) => (
                <tr key={group.name} className="border-t border-line">
                  <th scope="row" className="sticky left-0 bg-surface py-2 pr-3 text-left font-semibold">
                    {group.name}
                  </th>
                  {result.weeks.map((week) => {
                    const value = week.values[group.name] ?? 0;
                    const opacity = value > 0 ? 0.12 + (value / maxWeekly) * 0.55 : 0;
                    return (
                      <td
                        key={`${group.name}-${week.weekStart}`}
                        className="px-1 py-2 text-center font-mono"
                        style={opacity ? { backgroundColor: `rgba(36, 132, 103, ${opacity})` } : undefined}
                        aria-label={`${group.name}, week of ${week.weekStart}: ${formatNumber(value, 1)} set-equivalents`}
                      >
                        {value ? formatNumber(value, 1) : "—"}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Training consistency                                                       */
/* -------------------------------------------------------------------------- */

export function ConsistencySection({
  consistency,
  idPrefix = "consistency",
}: {
  consistency: TrainingConsistencyResult;
  idPrefix?: string;
}) {
  const headingId = `${idPrefix}-heading`;
  const maxWeekCount = Math.max(...consistency.weekly.map((point) => point.count), 1);

  return (
    <section className="surface-card min-w-0 p-4 md:p-5" aria-labelledby={headingId}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="eyebrow flex items-center gap-2">
            <CalendarDays aria-hidden="true" className="size-3.5" />
            Training consistency
          </p>
          <h2 id={headingId} className="mt-1 flex items-center gap-2 text-lg font-bold tracking-tight">
            <BarChart3 aria-hidden="true" className="size-4 text-accent" />
            Weekly rhythm and streaks
          </h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted">
            Monday-based weeks in your saved timezone ({consistency.timezone}) · completed workouts only ·
            no readiness score
          </p>
        </div>
        <InsightStatusBadge tier={consistency.tier} label={consistency.tierLabel} />
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-lg border border-line bg-bg px-3 py-2.5">
          <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">Sessions</dt>
          <dd className="mt-1 font-mono text-xl font-bold">{consistency.totalSessions}</dd>
        </div>
        <div className="rounded-lg border border-line bg-bg px-3 py-2.5">
          <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">Active weeks</dt>
          <dd className="mt-1 font-mono text-xl font-bold">
            {consistency.activeWeeks}
            <span className="text-sm font-normal text-muted">/{consistency.weeks}</span>
          </dd>
        </div>
        <div className="rounded-lg border border-line bg-bg px-3 py-2.5">
          <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">Current streak</dt>
          <dd className="mt-1 font-mono text-xl font-bold">
            {consistency.currentStreakWeeks}
            <span className="ml-1 text-xs font-normal text-muted">wk</span>
          </dd>
        </div>
        <div className="rounded-lg border border-line bg-bg px-3 py-2.5">
          <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">Longest streak</dt>
          <dd className="mt-1 font-mono text-xl font-bold">
            {consistency.longestStreakWeeks}
            <span className="ml-1 text-xs font-normal text-muted">wk</span>
          </dd>
        </div>
      </dl>

      <ol
        className="mt-4 grid grid-cols-12 gap-1 sm:gap-1.5"
        aria-label="Completed sessions per week"
      >
        {consistency.weekly.map((point) => {
          const date = new Date(`${point.weekStart}T12:00:00.000Z`);
          const label = formatDate(date, "UTC");
          const shortLabel = new Intl.DateTimeFormat("en", {
            month: "numeric",
            day: "numeric",
            timeZone: "UTC",
          }).format(date);
          const height =
            point.count === 0 ? 4 : Math.max(12, Math.round((point.count / maxWeekCount) * 100));
          return (
            <li
              key={point.weekStart}
              className="flex min-w-0 flex-col items-center gap-1"
              aria-label={`Week of ${label}: ${point.count} completed session${point.count === 1 ? "" : "s"}`}
              title={`Week of ${label}: ${point.count}`}
            >
              <span className="font-mono text-[0.66rem] font-bold">{point.count}</span>
              <span className="flex h-20 w-full items-end justify-center rounded-md border border-line bg-bg p-0.5">
                <span
                  className={"block w-full rounded-sm " + (point.count > 0 ? "bg-accent" : "bg-line")}
                  style={{ height: `${height}%` }}
                />
              </span>
              <span className="w-full truncate text-center font-mono text-[0.52rem] leading-tight text-muted">
                {shortLabel}
              </span>
            </li>
          );
        })}
      </ol>

      <details className="mt-3 rounded-lg border border-line bg-bg px-3 py-2">
        <summary className="cursor-pointer text-xs font-semibold text-ink">
          Definitions ({consistency.definitions.length})
        </summary>
        <ul className="mt-2 grid gap-1 text-[0.68rem] leading-relaxed text-muted">
          {consistency.definitions.map((line) => (
            <li key={line} className="flex items-start gap-1.5">
              <span aria-hidden="true" className="mt-1.5 size-1 shrink-0 rounded-full bg-accent" />
              <span>{line}</span>
            </li>
          ))}
          {consistency.caveats.map((line) => (
            <li key={line} className="flex items-start gap-1.5">
              <span aria-hidden="true" className="mt-1.5 size-1 shrink-0 rounded-full bg-warn" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Repeat-load rep performance                                                */
/* -------------------------------------------------------------------------- */

export function RepeatLoadSection({
  result,
  units = "kg",
  idPrefix = "repeat-load",
  linkWorkouts = true,
  title = "Repeat-load rep performance",
}: {
  result: RepeatLoadResult;
  units?: Units;
  idPrefix?: string;
  linkWorkouts?: boolean;
  title?: string;
}) {
  const headingId = `${idPrefix}-heading`;
  return (
    <section className="surface-card min-w-0 p-4 md:p-5" aria-labelledby={headingId}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="eyebrow flex items-center gap-2">
            <Repeat2 aria-hidden="true" className="size-3.5" />
            Repeat-load reps
          </p>
          <h2 id={headingId} className="mt-1 flex items-center gap-2 text-lg font-bold tracking-tight">
            <ChartNoAxesColumn aria-hidden="true" className="size-4 text-accent" />
            {title}
          </h2>
          <p className="mt-0.5 max-w-2xl text-xs leading-relaxed text-muted">
            Completed normal working sets grouped by exact recorded load. Best reps per session at the
            same load; latest vs earliest appears only with at least 3 sessions at that load.
          </p>
        </div>
        <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.66rem] text-muted">
          {result.groups.length} load{result.groups.length === 1 ? "" : "s"}
        </span>
      </div>

      {result.groups.length === 0 ? (
        <p className="mt-4 flex items-start gap-2 rounded-lg border border-line bg-bg px-3.5 py-3 text-sm leading-relaxed text-muted">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            No comparable weighted working sets with a recorded load are available
            {result.exerciseKey ? " for this exercise" : ""} yet. Warm-up, drop, failure and incomplete
            sets are excluded, and unknown load conventions are not compared automatically.
          </span>
        </p>
      ) : (
        <div className="mt-4 grid min-w-0 gap-3">
          {result.groups.map((group) => (
            <article key={group.key} className="min-w-0 rounded-xl border border-line bg-bg p-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="break-words text-sm font-bold tracking-tight">
                    {group.name} · {formatNumber(fromKg(group.loadKg, units), 1)} {units}
                  </h3>
                  <p className="mt-0.5 text-xs text-muted">
                    <span className="font-mono">{group.sessionCount}</span> session
                    {group.sessionCount === 1 ? "" : "s"} at this exact load
                  </p>
                </div>
                <InsightStatusBadge tier={group.tier} label={group.tierLabel} />
              </div>

              {group.comparison ? (
                <dl className="mt-3 grid grid-cols-3 gap-2">
                  <div className="rounded-lg border border-line bg-surface px-2.5 py-2">
                    <dt className="text-[0.6rem] font-semibold uppercase tracking-wide text-muted">
                      Earliest
                    </dt>
                    <dd className="mt-0.5 font-mono text-lg font-bold">
                      {group.comparison.earliestReps}
                      <span className="ml-1 text-xs font-normal text-muted">reps</span>
                    </dd>
                  </div>
                  <div className="rounded-lg border border-line bg-surface px-2.5 py-2">
                    <dt className="text-[0.6rem] font-semibold uppercase tracking-wide text-muted">
                      Latest
                    </dt>
                    <dd className="mt-0.5 font-mono text-lg font-bold">
                      {group.comparison.latestReps}
                      <span className="ml-1 text-xs font-normal text-muted">reps</span>
                    </dd>
                  </div>
                  <div className="rounded-lg border border-line bg-surface px-2.5 py-2">
                    <dt className="text-[0.6rem] font-semibold uppercase tracking-wide text-muted">
                      Change
                    </dt>
                    <dd className="mt-0.5 font-mono text-lg font-bold">
                      {group.comparison.changeReps > 0 ? "+" : ""}
                      {group.comparison.changeReps}
                      <span className="ml-1 text-xs font-normal text-muted">
                        {group.comparison.changePercent !== null
                          ? `(${group.comparison.changePercent > 0 ? "+" : ""}${formatNumber(group.comparison.changePercent, 1)}%)`
                          : "reps"}
                      </span>
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="mt-3 rounded-lg border border-line bg-surface px-3 py-2 text-xs leading-relaxed text-muted">
                  Latest vs earliest is hidden because fewer than 3 sessions exist at this exact load.
                  Treat the per-session reps below as observations only.
                </p>
              )}

              <div className="mt-3 overflow-x-auto rounded-lg border border-line">
                <table className="w-full min-w-[340px] text-left text-sm">
                  <caption className="sr-only">
                    Repeat-load sessions for {group.name} at {group.loadKg} kg
                  </caption>
                  <thead>
                    <tr className="border-b border-line bg-surface-2 text-xs uppercase tracking-wider text-muted">
                      <th scope="col" className="px-2.5 py-2 font-semibold">Date</th>
                      <th scope="col" className="px-2.5 py-2 font-semibold">Session</th>
                      <th scope="col" className="px-2.5 py-2 text-right font-semibold">Best reps</th>
                      <th scope="col" className="px-2.5 py-2 text-right font-semibold">Sets</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.observations.map((observation) => (
                      <tr key={observation.workoutId} className="border-b border-line/60 last:border-0">
                        <td className="whitespace-nowrap px-2.5 py-2 text-xs">
                          {formatDate(observation.date, observation.timezone)}
                        </td>
                        <td className="px-2.5 py-2 text-xs font-medium">
                          {linkWorkouts ? (
                            <Link
                              href={`/workouts/${observation.workoutId}`}
                              className="underline-offset-2 hover:text-accent hover:underline"
                            >
                              {observation.title}
                            </Link>
                          ) : (
                            observation.title
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2 text-right font-mono">
                          {observation.bestReps}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2 text-right font-mono text-xs text-muted">
                          {observation.workingSetCount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="mt-2 text-[0.68rem] leading-relaxed text-muted">{group.caveat}</p>
            </article>
          ))}
        </div>
      )}

      <details className="mt-3 rounded-lg border border-line bg-bg px-3 py-2">
        <summary className="cursor-pointer text-xs font-semibold text-ink">
          Definitions &amp; caveats
        </summary>
        <ul className="mt-2 grid gap-1 text-[0.68rem] leading-relaxed text-muted">
          {result.definitions.map((line) => (
            <li key={line} className="flex items-start gap-1.5">
              <span aria-hidden="true" className="mt-1.5 size-1 shrink-0 rounded-full bg-accent" />
              <span>{line}</span>
            </li>
          ))}
          <li className="flex items-start gap-1.5">
            <span aria-hidden="true" className="mt-1.5 size-1 shrink-0 rounded-full bg-warn" />
            <span>{result.caveat}</span>
          </li>
        </ul>
      </details>
    </section>
  );
}

/** Small helper so duration summaries match the table formatting elsewhere. */
export function formatDurationSummary(seconds: number): string {
  return formatSeconds(seconds);
}
