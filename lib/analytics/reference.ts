import type { ExerciseSnapshot } from "../types";
import { localDateKey } from "./dates";
import { completedWorkouts, exerciseComparableKey, isWorkingSet } from "./engine";
import type { AnalyticsSet, AnalyticsWorkout } from "./types";

export type PreviousWorkingSetReference = Pick<
  AnalyticsSet,
  "actualLoadKg" | "actualReps" | "actualRpe" | "durationSeconds" | "distanceM"
>;

export interface PreviousExerciseReference {
  workoutId: string;
  workoutTitle: string;
  date: string;
  dateKey: string;
  timezone: string;
  snapshot: ExerciseSnapshot;
  /** Completed normal working sets from that session, in logged order. */
  sets: PreviousWorkingSetReference[];
}

/**
 * Read-only "last time" references for each exercise, keyed by comparable key
 * (exercise, metric and load convention). Only completed workouts that started
 * strictly before `before` are considered, and only completed normal working
 * sets are shown. These values are reference hints, never actual results.
 */
export function previousExerciseReferences(
  workouts: AnalyticsWorkout[],
  options: { before: string | Date; excludeWorkoutId?: string },
): Record<string, PreviousExerciseReference> {
  const beforeMs = new Date(options.before).getTime();
  if (!Number.isFinite(beforeMs)) return {};

  const earlier = completedWorkouts(workouts)
    .filter(
      (workout) =>
        workout.id !== options.excludeWorkoutId &&
        new Date(workout.startAt).getTime() < beforeMs,
    )
    .slice()
    .sort((a, b) => new Date(b.startAt).getTime() - new Date(a.startAt).getTime());

  const references: Record<string, PreviousExerciseReference> = {};

  for (const workout of earlier) {
    const seenInWorkout = new Set<string>();
    for (const exercise of workout.exercises) {
      const key = exerciseComparableKey(exercise);
      if (references[key] || seenInWorkout.has(key)) continue;
      seenInWorkout.add(key);

      const sets = workout.exercises
        .filter((entry) => exerciseComparableKey(entry) === key)
        .flatMap((entry) => entry.sets)
        .filter(isWorkingSet)
        .map((set) => ({
          actualLoadKg: set.actualLoadKg,
          actualReps: set.actualReps,
          actualRpe: set.actualRpe,
          durationSeconds: set.durationSeconds,
          distanceM: set.distanceM,
        }));

      if (sets.length === 0) continue;

      references[key] = {
        workoutId: workout.id,
        workoutTitle: workout.title,
        date: workout.startAt,
        dateKey: localDateKey(workout.startAt, workout.timezone),
        timezone: workout.timezone,
        snapshot: exercise.snapshot,
        sets,
      };
    }
  }

  return references;
}
