import type { ExerciseSnapshot } from "../types";
import {
  completedWorkouts,
  e1rmUnsupportedReason,
  estimateE1rm,
  exerciseComparableKey,
  isWorkingSet,
  volumeUnsupportedReason,
} from "./engine";
import { localDateKey } from "./dates";
import type { AnalyticsWorkout } from "./types";

/** One exercise summarized within one completed workout. */
export interface ExerciseSessionSummary {
  workoutId: string;
  workoutTitle: string;
  date: string;
  dateKey: string;
  timezone: string;
  snapshot: ExerciseSnapshot;
  workingSetCount: number;
  /** Best Epley estimate across working sets; null when unsupported/unknown. */
  e1rm: number | null;
  /** Working-set volume load in kg; null when unsupported/unknown. */
  volumeKg: number | null;
}

/** Comparison of one exercise in the current workout with its previous session. */
export interface ExerciseComparison {
  key: string;
  name: string;
  current: ExerciseSessionSummary;
  previous: ExerciseSessionSummary | null;
  /** current minus previous; null when either side is unavailable. */
  e1rmDelta: number | null;
  volumeDeltaKg: number | null;
  workingSetDelta: number;
  e1rmUnsupportedReason: string | null;
  volumeUnsupportedReason: string | null;
}

function summarizeExercise(
  workout: AnalyticsWorkout,
  exerciseKey: string,
): ExerciseSessionSummary | null {
  const entries = workout.exercises.filter(
    (exercise) => exerciseComparableKey(exercise) === exerciseKey,
  );
  if (entries.length === 0) return null;

  const workingSets = entries.flatMap((entry) => entry.sets).filter(isWorkingSet);
  if (workingSets.length === 0) return null;

  const snapshot = entries[entries.length - 1].snapshot;
  const e1rms = workingSets
    .map((set) => estimateE1rm(set, snapshot))
    .filter((value): value is number => value !== null);

  let volumeKg: number | null = null;
  if (volumeUnsupportedReason(snapshot) === null) {
    const eligible = workingSets.filter(
      (set) =>
        set.actualLoadKg !== null &&
        set.actualReps !== null &&
        set.actualReps > 0,
    );
    if (eligible.length > 0) {
      volumeKg = eligible.reduce(
        (sum, set) => sum + (set.actualLoadKg as number) * (set.actualReps as number),
        0,
      );
    }
  }

  return {
    workoutId: workout.id,
    workoutTitle: workout.title,
    date: workout.startAt,
    dateKey: localDateKey(workout.startAt, workout.timezone),
    timezone: workout.timezone,
    snapshot,
    workingSetCount: workingSets.length,
    e1rm: e1rms.length > 0 ? Math.max(...e1rms) : null,
    volumeKg,
  };
}

function startTime(workout: AnalyticsWorkout): number {
  return new Date(workout.startAt).getTime();
}

/**
 * Compares each exercise in a completed workout with the most recent earlier
 * completed workout that contains the same comparable exercise (same exercise,
 * metric and load convention) and at least one completed working set.
 *
 * The result is descriptive: deltas are simple differences, never an
 * inferential claim about progress or causation. Exercises without a previous
 * comparable session are still returned with `previous: null`.
 */
export function compareWorkoutWithPrevious(
  workouts: AnalyticsWorkout[],
  workoutId: string,
): ExerciseComparison[] {
  const completed = completedWorkouts(workouts)
    .slice()
    .sort((a, b) => startTime(a) - startTime(b));
  const current = completed.find((workout) => workout.id === workoutId);
  if (!current) return [];

  const earlier = completed
    .filter((workout) => workout.id !== current.id && startTime(workout) < startTime(current))
    .reverse();

  const seen = new Set<string>();
  const comparisons: ExerciseComparison[] = [];

  for (const exercise of current.exercises) {
    const key = exerciseComparableKey(exercise);
    if (seen.has(key)) continue;
    seen.add(key);

    const currentSummary = summarizeExercise(current, key);
    if (!currentSummary) continue;

    let previous: ExerciseSessionSummary | null = null;
    for (const workout of earlier) {
      const summary = summarizeExercise(workout, key);
      if (summary) {
        previous = summary;
        break;
      }
    }

    const e1rmDelta =
      currentSummary.e1rm !== null && previous?.e1rm != null
        ? currentSummary.e1rm - previous.e1rm
        : null;
    const volumeDeltaKg =
      currentSummary.volumeKg !== null && previous?.volumeKg != null
        ? currentSummary.volumeKg - previous.volumeKg
        : null;

    comparisons.push({
      key,
      name: currentSummary.snapshot.name,
      current: currentSummary,
      previous,
      e1rmDelta,
      volumeDeltaKg,
      workingSetDelta: previous
        ? currentSummary.workingSetCount - previous.workingSetCount
        : 0,
      e1rmUnsupportedReason: e1rmUnsupportedReason(currentSummary.snapshot),
      volumeUnsupportedReason: volumeUnsupportedReason(currentSummary.snapshot),
    });
  }

  return comparisons;
}
