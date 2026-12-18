import type { Metadata } from "next";
import Link from "next/link";
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Dumbbell,
  History,
  Search,
  TriangleAlert,
} from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import {
  buildMonthGrid,
  isValidMonthKey,
  localDateKey,
  localMonthKey,
  shiftMonthKey,
} from "@/lib/analytics/dates";
import { summarizeSession } from "@/lib/analytics/engine";
import { loadAnalyticsWorkouts } from "@/lib/analytics/repository";
import type { AnalyticsWorkout } from "@/lib/analytics/types";
import { requireUser } from "@/lib/auth/session";
import { countCheckInFields } from "@/lib/context/labels";
import { getDb } from "@/lib/db";
import type { Units } from "@/lib/types";
import { formatDateTime, formatNumber, fromKg } from "@/lib/utils";
import { filterHistoryWorkouts, normalizeHistoryQuery, sessionsByLocalDate } from "@/lib/workouts/history";
import { formatSeconds } from "@/lib/workouts/format";

export const metadata: Metadata = { title: "History" };
export const dynamic = "force-dynamic";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function monthLabel(monthKey: string): string {
  const [year, month] = monthKey.split("-").map(Number);
  return new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );
}

function historyHref(params: { q?: string; status?: string; month?: string }): string {
  const search = new URLSearchParams();
  if (params.q) search.set("q", params.q);
  if (params.status && params.status !== "completed") search.set("status", params.status);
  if (params.month) search.set("month", params.month);
  const queryString = search.toString();
  return queryString ? `/history?${queryString}` : "/history";
}

function WorkoutCard({ workout, units }: { workout: AnalyticsWorkout; units: Units }) {
  const summary = summarizeSession(workout);
  const completed = workout.status === "completed";
  const exerciseNames = workout.exercises.map((exercise) => exercise.snapshot.name);
  const visibleNames = exerciseNames.slice(0, 4);
  const remaining = exerciseNames.length - visibleNames.length;
  const checkInFields = workout.context ? countCheckInFields(workout.context) : 0;

  return (
    <article className="surface-card p-4 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/workouts/${workout.id}`}
              className="text-base font-bold tracking-tight underline-offset-4 hover:text-accent hover:underline"
            >
              {workout.title}
            </Link>
            <span
              className={
                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.66rem] font-semibold " +
                (completed
                  ? "border-accent/35 bg-accent-soft text-accent"
                  : "border-warn/40 bg-warn/10 text-warn")
              }
            >
              {completed ? (
                <CheckCircle2 aria-hidden="true" className="size-3" />
              ) : (
                <TriangleAlert aria-hidden="true" className="size-3" />
              )}
              {completed ? "Completed" : "Abandoned"}
            </span>
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
            <span className="inline-flex items-center gap-1">
              <Clock3 aria-hidden="true" className="size-3.5" />
              {formatDateTime(workout.startAt, workout.timezone)}
            </span>
            {workout.planSnapshot?.routineTitle ? <span>· {workout.planSnapshot.routineTitle}</span> : null}
            {!completed ? <span>· Excluded from analytics</span> : null}
          </p>
        </div>
        <Link
          href={`/workouts/${workout.id}`}
          className={buttonVariants({ variant: "secondary", size: "sm" })}
        >
          View details
        </Link>
      </div>

      {completed ? (
        <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-lg border border-line bg-bg px-3 py-2">
            <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">Duration</dt>
            <dd className="mt-0.5 font-mono text-sm font-bold">
              {summary.durationSeconds === null ? "—" : formatSeconds(summary.durationSeconds)}
            </dd>
          </div>
          <div className="rounded-lg border border-line bg-bg px-3 py-2">
            <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">Working sets</dt>
            <dd className="mt-0.5 font-mono text-sm font-bold">
              {summary.workingSets}
              {summary.warmupSets > 0 ? (
                <span className="ml-1.5 text-xs font-normal text-muted">+{summary.warmupSets} warm-up</span>
              ) : null}
            </dd>
          </div>
          <div className="rounded-lg border border-line bg-bg px-3 py-2">
            <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">Volume</dt>
            <dd className="mt-0.5 font-mono text-sm font-bold">
              {summary.volumeKg === null
                ? "—"
                : `${formatNumber(fromKg(summary.volumeKg, units), 0)} ${units}`}
            </dd>
          </div>
          <div className="rounded-lg border border-line bg-bg px-3 py-2">
            <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">Check-in</dt>
            <dd className="mt-0.5 text-sm font-bold">
              {checkInFields > 0 ? `${checkInFields} field${checkInFields === 1 ? "" : "s"}` : "Not recorded"}
            </dd>
          </div>
        </dl>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-muted">
        <Dumbbell aria-hidden="true" className="size-3.5" />
        {visibleNames.length > 0 ? (
          <span className="min-w-0">
            {visibleNames.join(" · ")}
            {remaining > 0 ? ` · +${remaining} more` : ""}
          </span>
        ) : (
          <span>No exercises recorded</span>
        )}
      </div>

      {workout.status === "completed" && summary.volumeExcludedSets > 0 ? (
        <p className="mt-2 text-xs text-muted">
          {summary.volumeExcludedSets} working {summary.volumeExcludedSets === 1 ? "set uses" : "sets use"} a
          metric without a volume load and {summary.volumeExcludedSets === 1 ? "is" : "are"} excluded from
          volume.
        </p>
      ) : null}
    </article>
  );
}

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; month?: string }>;
}) {
  const user = await requireUser();
  const rawQuery = await searchParams;
  const timezone = user.timezone || "UTC";
  const units = user.units as Units;
  const now = new Date();
  const currentMonth = localMonthKey(now, timezone);
  // History defaults to all time; the calendar still opens on the current month.
  const query = normalizeHistoryQuery({ ...rawQuery, month: rawQuery.month ?? "all" }, currentMonth);

  const allWorkouts = await loadAnalyticsWorkouts(getDb(), user.id, { includeAbandoned: true });
  const filtered = filterHistoryWorkouts(allWorkouts, query);
  const sessions = sessionsByLocalDate(filtered);

  const months = [...new Set(allWorkouts.map((workout) => localMonthKey(workout.startAt, workout.timezone)))]
    .sort((a, b) => b.localeCompare(a))
    .slice(0, 36);
  if (!months.includes(currentMonth)) months.unshift(currentMonth);

  const completedFiltered = filtered.filter((workout) => workout.status === "completed");
  const abandonedFiltered = filtered.length - completedFiltered.length;
  const summaries = completedFiltered.map((workout) => summarizeSession(workout));
  const workingSets = summaries.reduce((sum, summary) => sum + summary.workingSets, 0);
  const knownVolumes = summaries
    .map((summary) => summary.volumeKg)
    .filter((value): value is number => value !== null);
  const totalVolume = knownVolumes.length > 0 ? knownVolumes.reduce((sum, value) => sum + value, 0) : null;

  const calendarMonth = isValidMonthKey(query.calendarMonth) ? query.calendarMonth : currentMonth;
  const grid = buildMonthGrid(calendarMonth);
  const todayKey = localDateKey(now, timezone);
  const calendarHref = (monthKey: string) =>
    historyHref({
      q: query.query,
      status: query.status,
      month: monthKey === currentMonth && query.month === "all" ? "all" : monthKey,
    });

  const hasAnyWorkouts = allWorkouts.length > 0;
  const filtersActive = query.query !== "" || query.status !== "completed" || query.month !== "all";

  return (
    <div className="animate-fade-rise">
      <PageHeader
        eyebrow="History"
        title="Workout history"
        description="Review finished sessions, their sets and the context attached to them. Abandoned sessions stay visible here but are excluded from analytics."
        actions={
          hasAnyWorkouts ? (
            <Link href="/progress" className={buttonVariants({ variant: "secondary", size: "sm" })}>
              View progress
            </Link>
          ) : null
        }
      />

      {!hasAnyWorkouts ? (
        <EmptyState
          icon={<History aria-hidden="true" className="size-5" />}
          title="No finished workouts yet"
          description="Finish a session from the logger and it will appear here with its exercises, sets and optional check-in context."
          action={
            <Link href="/train" className={buttonVariants({ variant: "primary" })}>
              Go to train
            </Link>
          }
        />
      ) : (
        <>
          <section aria-label="History filters" className="surface-card p-4 md:p-5">
            <form
              key={`${query.query}|${query.status}|${query.month}`}
              method="get"
              action="/history"
              className="grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
            >
              <label className="grid gap-1.5 text-xs font-semibold text-muted">
                Search
                <span className="relative block">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                  />
                  <input
                    type="search"
                    name="q"
                    defaultValue={query.query}
                    maxLength={80}
                    placeholder="Title, routine or exercise"
                    className="field-input pl-9"
                  />
                </span>
              </label>
              <label className="grid gap-1.5 text-xs font-semibold text-muted">
                Status
                <select name="status" defaultValue={query.status} className="field-input">
                  <option value="completed">Completed</option>
                  <option value="abandoned">Abandoned</option>
                  <option value="all">All statuses</option>
                </select>
              </label>
              <label className="grid gap-1.5 text-xs font-semibold text-muted">
                Month
                <select name="month" defaultValue={query.month === "all" ? "all" : query.month} className="field-input">
                  <option value="all">All months</option>
                  {months.map((month) => (
                    <option key={month} value={month}>
                      {monthLabel(month)}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex items-end gap-2">
                <button type="submit" className={buttonVariants({ variant: "primary", className: "flex-1 lg:flex-none" })}>
                  Apply
                </button>
                <Link href="/history" className={buttonVariants({ variant: "ghost" })}>
                  Clear
                </Link>
              </div>
            </form>
          </section>

          <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="grid content-start gap-3 order-2 lg:order-1">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="surface-card p-4">
                  <p className="eyebrow">Sessions</p>
                  <p className="mt-1.5 font-mono text-2xl font-bold">{completedFiltered.length}</p>
                  {abandonedFiltered > 0 ? (
                    <p className="mt-0.5 text-xs text-muted">{abandonedFiltered} abandoned</p>
                  ) : null}
                </div>
                <div className="surface-card p-4">
                  <p className="eyebrow">Working sets</p>
                  <p className="mt-1.5 font-mono text-2xl font-bold">{workingSets}</p>
                </div>
                <div className="surface-card col-span-2 p-4">
                  <p className="eyebrow">Volume load</p>
                  <p className="mt-1.5 font-mono text-2xl font-bold">
                    {totalVolume === null ? "—" : formatNumber(fromKg(totalVolume, units), 0)}
                    {totalVolume !== null ? (
                      <span className="ml-1 text-sm font-normal text-muted">{units}</span>
                    ) : null}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">Comparable weight + reps working sets only</p>
                </div>
              </div>

              {filtered.length === 0 ? (
                <div className="surface-card p-6 text-center">
                  <h2 className="text-base font-bold">No sessions match these filters</h2>
                  <p className="mx-auto mt-1 max-w-md text-sm text-muted">
                    {filtersActive
                      ? "Try another month or clear the filters to see all history."
                      : "Completed workouts will appear here."}
                  </p>
                  {filtersActive ? (
                    <Link href="/history" className={buttonVariants({ variant: "secondary", size: "sm", className: "mt-4" })}>
                      Clear filters
                    </Link>
                  ) : null}
                </div>
              ) : (
                <div className="grid gap-3">
                  {filtered.map((workout) => (
                    <WorkoutCard key={workout.id} workout={workout} units={units} />
                  ))}
                </div>
              )}
            </div>

            <aside className="order-1 lg:order-2">
              <section className="surface-card p-4 lg:sticky lg:top-20" aria-labelledby="calendar-heading">
                <div className="flex items-center justify-between gap-2">
                  <h2 id="calendar-heading" className="flex items-center gap-2 text-sm font-bold">
                    <CalendarDays aria-hidden="true" className="size-4 text-accent" />
                    {monthLabel(calendarMonth)}
                  </h2>
                  <div className="flex items-center gap-1">
                    <Link
                      href={calendarHref(shiftMonthKey(calendarMonth, -1))}
                      aria-label={`Previous month, ${monthLabel(shiftMonthKey(calendarMonth, -1))}`}
                      className={buttonVariants({ variant: "ghost", size: "icon", className: "size-9" })}
                    >
                      <ChevronLeft aria-hidden="true" className="size-4" />
                    </Link>
                    <Link
                      href={calendarHref(shiftMonthKey(calendarMonth, 1))}
                      aria-label={`Next month, ${monthLabel(shiftMonthKey(calendarMonth, 1))}`}
                      className={buttonVariants({ variant: "ghost", size: "icon", className: "size-9" })}
                    >
                      <ChevronRight aria-hidden="true" className="size-4" />
                    </Link>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-7 gap-1 text-center font-mono text-[0.62rem] uppercase tracking-wide text-muted">
                  {WEEKDAYS.map((day) => (
                    <span key={day} className="py-1">
                      {day}
                    </span>
                  ))}
                </div>
                <div className="mt-1 grid grid-cols-7 gap-1">
                  {grid.map((cell) => {
                    const dayWorkouts = sessions.get(cell.dateKey) ?? [];
                    const completedCount = dayWorkouts.filter((workout) => workout.status === "completed").length;
                    const abandonedCount = dayWorkouts.length - completedCount;
                    const isToday = cell.dateKey === todayKey;
                    const label =
                      dayWorkouts.length > 0
                        ? `${monthLabel(cell.dateKey.slice(0, 7))} ${cell.day}: ${dayWorkouts
                            .map((workout) => workout.title)
                            .join(", ")}`
                        : undefined;
                    const className =
                      "relative flex aspect-square min-h-9 flex-col items-center justify-center rounded-lg border text-xs transition-colors " +
                      (cell.inMonth
                        ? "border-line bg-bg text-ink"
                        : "border-transparent text-muted/50") +
                      (isToday ? " ring-1 ring-accent" : "") +
                      (dayWorkouts.length > 0 ? " hover:border-accent hover:bg-accent-soft/40" : "");
                    const content = (
                      <>
                        <span className={dayWorkouts.length > 0 ? "font-bold" : ""}>{cell.day}</span>
                        {dayWorkouts.length > 0 ? (
                          <span className="mt-0.5 flex items-center gap-0.5" aria-hidden="true">
                            {Array.from({ length: Math.min(completedCount, 3) }).map((_, index) => (
                              <span key={`c-${index}`} className="size-1.5 rounded-full bg-accent" />
                            ))}
                            {abandonedCount > 0 ? (
                              <span className="size-1.5 rounded-full bg-warn" />
                            ) : null}
                          </span>
                        ) : null}
                      </>
                    );
                    return dayWorkouts.length > 0 ? (
                      <Link
                        key={cell.dateKey}
                        href={`/workouts/${dayWorkouts[0].id}`}
                        aria-label={label}
                        title={label}
                        className={className}
                      >
                        {content}
                      </Link>
                    ) : (
                      <span key={cell.dateKey} className={className} aria-hidden={!cell.inMonth}>
                        {content}
                      </span>
                    );
                  })}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.68rem] text-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-1.5 rounded-full bg-accent" /> Completed
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-1.5 rounded-full bg-warn" /> Abandoned
                  </span>
                  <span>Times use each session’s saved timezone.</span>
                </div>
                {query.month === "all" ? (
                  <p className="mt-2 text-[0.68rem] text-muted">
                    Calendar shows the current month; choose a month to focus the list.
                  </p>
                ) : null}
              </section>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
