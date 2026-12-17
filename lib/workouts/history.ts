import { isValidMonthKey, localDateKey, localMonthKey } from "../analytics/dates";
import type { AnalyticsWorkout } from "../analytics/types";

export type HistoryStatusFilter = "completed" | "abandoned" | "all";

export interface HistoryQuery {
  query: string;
  status: HistoryStatusFilter;
  /** YYYY-MM or "all". */
  month: string;
  /** Month shown in the calendar (selected month, or current month when listing all time). */
  calendarMonth: string;
}

export function normalizeHistoryQuery(
  raw: { q?: string | string[]; status?: string | string[]; month?: string | string[] },
  currentMonth: string,
): HistoryQuery {
  const pick = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";
  const query = pick(raw.q).trim().slice(0, 80);
  const statusRaw = pick(raw.status);
  const status: HistoryStatusFilter =
    statusRaw === "all" || statusRaw === "abandoned" ? statusRaw : "completed";
  const monthRaw = pick(raw.month);
  let month = currentMonth;
  if (monthRaw === "all") month = "all";
  else if (isValidMonthKey(monthRaw)) month = monthRaw;
  return {
    query,
    status,
    month,
    calendarMonth: month === "all" ? currentMonth : month,
  };
}

/** Filters non-active history by status, local session month, and title/exercise search. */
export function filterHistoryWorkouts(
  workouts: AnalyticsWorkout[],
  query: Pick<HistoryQuery, "query" | "status" | "month">,
): AnalyticsWorkout[] {
  const needle = query.query.trim().toLowerCase();
  return workouts
    .filter((workout) => {
      if (query.status !== "all" && workout.status !== query.status) return false;
      if (query.month !== "all" && localMonthKey(workout.startAt, workout.timezone) !== query.month) {
        return false;
      }
      if (!needle) return true;
      const haystack = [
        workout.title,
        workout.planSnapshot?.routineTitle ?? "",
        ...workout.exercises.map((exercise) => exercise.snapshot.name),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    })
    .sort((a, b) => b.startAt.localeCompare(a.startAt));
}

export function sessionsByLocalDate(
  workouts: AnalyticsWorkout[],
): Map<string, AnalyticsWorkout[]> {
  const map = new Map<string, AnalyticsWorkout[]>();
  for (const workout of workouts) {
    const dateKey = localDateKey(workout.startAt, workout.timezone);
    const list = map.get(dateKey) ?? [];
    list.push(workout);
    map.set(dateKey, list);
  }
  return map;
}
