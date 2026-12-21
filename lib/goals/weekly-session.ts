import { addDaysToDateKey, localDateKey, startOfWeekMonday } from "../analytics/dates";
import { completedWorkouts } from "../analytics/engine";
import type { AnalyticsWorkout } from "../analytics/types";

export interface WeeklySessionGoalProgress {
  weekStart: string;
  weekEnd: string;
  target: number;
  completedSessions: number;
  remainingSessions: number;
  progressPercent: number;
  achieved: boolean;
}

/**
 * Describes progress against the user's own weekly session target. The target
 * is not a recommendation; sessions are grouped in the current saved timezone.
 */
export function buildWeeklySessionGoalProgress(
  workouts: AnalyticsWorkout[],
  timezone: string,
  target: number | null,
  now = new Date(),
): WeeklySessionGoalProgress | null {
  if (target === null || !Number.isInteger(target) || target < 1 || target > 14) return null;

  const weekStart = startOfWeekMonday(localDateKey(now, timezone));
  const completedSessions = completedWorkouts(workouts).filter((workout) => {
    const workoutDate = localDateKey(workout.startAt, timezone);
    return startOfWeekMonday(workoutDate) === weekStart;
  }).length;
  const achieved = completedSessions >= target;

  return {
    weekStart,
    weekEnd: addDaysToDateKey(weekStart, 6),
    target,
    completedSessions,
    remainingSessions: Math.max(0, target - completedSessions),
    progressPercent: Math.min(100, Math.round((completedSessions / target) * 100)),
    achieved,
  };
}
