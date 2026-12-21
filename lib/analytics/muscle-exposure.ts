import { MUSCLE_GROUPS } from "../exercises/builtin";
import { addDaysToDateKey, localDateKey, startOfWeekMonday } from "./dates";
import { completedWorkouts, isWorkingSet } from "./engine";
import type { AnalyticsWorkout } from "./types";

export interface MuscleExposureGroup {
  name: string;
  primarySetEquivalents: number;
  secondarySetEquivalents: number;
  totalSetEquivalents: number;
  averagePerWeek: number;
  sessions: number;
  lastTrainedDate: string | null;
}

export interface MuscleExposureWeek {
  weekStart: string;
  values: Record<string, number>;
}

export interface MuscleExposureResult {
  weeks: MuscleExposureWeek[];
  groups: MuscleExposureGroup[];
  unmappedWorkingSets: number;
  weighting: { primary: number; secondary: number };
}

/**
 * Counts completed normal working sets by catalog muscle groups over recent
 * Monday-based weeks. Primary muscles receive 1 set-equivalent and secondary
 * muscles receive 0.5. This is a transparent bookkeeping heuristic, not a
 * physiological dose or a recommendation about how much anyone should train.
 */
export function buildMuscleExposure(
  workouts: AnalyticsWorkout[],
  timezone: string,
  options: { weeks?: number; now?: Date } = {},
): MuscleExposureResult {
  const requestedWeeks = options.weeks ?? 12;
  const weekCount = Number.isFinite(requestedWeeks)
    ? Math.min(52, Math.max(1, Math.trunc(requestedWeeks)))
    : 12;
  const now = options.now ?? new Date();
  const currentWeek = startOfWeekMonday(localDateKey(now, timezone));
  const weekStarts = Array.from({ length: weekCount }, (_, index) =>
    addDaysToDateKey(currentWeek, (index - weekCount + 1) * 7),
  );
  const weekIndex = new Map(weekStarts.map((weekStart, index) => [weekStart, index]));
  const allGroups = new Set<string>(MUSCLE_GROUPS);
  for (const workout of completedWorkouts(workouts)) {
    const date = localDateKey(workout.startAt, timezone);
    if (!weekIndex.has(startOfWeekMonday(date))) continue;
    for (const exercise of workout.exercises) {
      for (const name of [...(exercise.primaryMuscles ?? []), ...(exercise.secondaryMuscles ?? [])]) {
        const cleaned = name.trim();
        if (cleaned) allGroups.add(cleaned);
      }
    }
  }
  const groupNames = [...allGroups].sort((a, b) => a.localeCompare(b));
  const totals = new Map<string, {
    primary: number;
    secondary: number;
    sessions: Set<string>;
    lastTrainedDate: string | null;
  }>();
  const valuesByWeek = weekStarts.map(() => Object.fromEntries(groupNames.map((name) => [name, 0])));
  let unmappedWorkingSets = 0;

  for (const workout of completedWorkouts(workouts)) {
    const date = localDateKey(workout.startAt, timezone);
    const index = weekIndex.get(startOfWeekMonday(date));
    if (index === undefined) continue;

    for (const exercise of workout.exercises) {
      const setCount = exercise.sets.filter(isWorkingSet).length;
      if (!setCount) continue;
      const primary = new Set((exercise.primaryMuscles ?? []).map((name) => name.trim()).filter(Boolean));
      const secondary = new Set(
        (exercise.secondaryMuscles ?? [])
          .map((name) => name.trim())
          .filter((name) => name && !primary.has(name)),
      );
      if (!primary.size && !secondary.size) {
        unmappedWorkingSets += setCount;
        continue;
      }

      for (const name of primary) {
        const current = totals.get(name) ?? {
          primary: 0,
          secondary: 0,
          sessions: new Set<string>(),
          lastTrainedDate: null,
        };
        current.primary += setCount;
        current.sessions.add(workout.id);
        current.lastTrainedDate = current.lastTrainedDate === null || date > current.lastTrainedDate
          ? date
          : current.lastTrainedDate;
        totals.set(name, current);
        valuesByWeek[index][name] += setCount;
      }
      for (const name of secondary) {
        const current = totals.get(name) ?? {
          primary: 0,
          secondary: 0,
          sessions: new Set<string>(),
          lastTrainedDate: null,
        };
        current.secondary += setCount * 0.5;
        current.sessions.add(workout.id);
        current.lastTrainedDate = current.lastTrainedDate === null || date > current.lastTrainedDate
          ? date
          : current.lastTrainedDate;
        totals.set(name, current);
        valuesByWeek[index][name] += setCount * 0.5;
      }
    }
  }

  const groups = groupNames
    .map((name): MuscleExposureGroup => {
      const current = totals.get(name);
      const primarySetEquivalents = current?.primary ?? 0;
      const secondarySetEquivalents = current?.secondary ?? 0;
      const totalSetEquivalents = primarySetEquivalents + secondarySetEquivalents;
      return {
        name,
        primarySetEquivalents,
        secondarySetEquivalents,
        totalSetEquivalents,
        averagePerWeek: totalSetEquivalents / weekCount,
        sessions: current?.sessions.size ?? 0,
        lastTrainedDate: current?.lastTrainedDate ?? null,
      };
    })
    .sort((a, b) =>
      b.averagePerWeek - a.averagePerWeek || a.name.localeCompare(b.name),
    );

  return {
    weeks: weekStarts.map((weekStart, index) => ({ weekStart, values: valuesByWeek[index] })),
    groups,
    unmappedWorkingSets,
    weighting: { primary: 1, secondary: 0.5 },
  };
}
