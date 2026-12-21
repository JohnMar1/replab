import { and, asc, eq, inArray, ne } from "drizzle-orm";
import type { AppDb } from "../db";
import { checkIns, exercises, workoutExercises, workoutSets, workouts } from "../db/schema";
import type { CheckInFields } from "../types";
import type { AnalyticsExercise, AnalyticsSet, AnalyticsWorkout } from "./types";

/**
 * Loads owned non-active workouts into the normalized analytics shape.
 * Completed workouts feed analytics; abandoned workouts are kept only for
 * history listing when requested and never counted in performance summaries.
 */
export async function loadAnalyticsWorkouts(
  db: AppDb,
  userId: string,
  options: { includeAbandoned?: boolean } = {},
): Promise<AnalyticsWorkout[]> {
  const workoutRows = await db
    .select()
    .from(workouts)
    .where(
      options.includeAbandoned
        ? and(eq(workouts.userId, userId), ne(workouts.status, "active"))
        : and(eq(workouts.userId, userId), eq(workouts.status, "completed")),
    )
    .orderBy(asc(workouts.startAt));
  if (workoutRows.length === 0) return [];

  const workoutIds = workoutRows.map((row) => row.id);
  const exerciseRows = await db
    .select()
    .from(workoutExercises)
    .where(inArray(workoutExercises.workoutId, workoutIds))
    .orderBy(asc(workoutExercises.loggedPosition));
  const catalogIds = [
    ...new Set(
      exerciseRows
        .map((row) => row.exerciseId)
        .filter((id): id is string => id !== null),
    ),
  ];
  const catalogRows = catalogIds.length
    ? await db
        .select({
          id: exercises.id,
          primaryMuscles: exercises.primaryMuscles,
          secondaryMuscles: exercises.secondaryMuscles,
        })
        .from(exercises)
        .where(inArray(exercises.id, catalogIds))
    : [];
  const catalogById = new Map(catalogRows.map((row) => [row.id, row]));
  const exerciseIds = exerciseRows.map((row) => row.id);
  const setRows = exerciseIds.length
    ? await db
        .select()
        .from(workoutSets)
        .where(inArray(workoutSets.workoutExerciseId, exerciseIds))
        .orderBy(asc(workoutSets.setIndex))
    : [];
  const checkInRows = await db
    .select()
    .from(checkIns)
    .where(inArray(checkIns.workoutId, workoutIds));

  const checkInByWorkout = new Map(checkInRows.map((row) => [row.workoutId, row]));
  const setsByExercise = new Map<string, AnalyticsSet[]>();
  for (const set of setRows) {
    const list = setsByExercise.get(set.workoutExerciseId) ?? [];
    list.push({
      id: set.id,
      setIndex: set.setIndex,
      setType: set.setType,
      actualLoadKg: set.actualLoadKg,
      actualReps: set.actualReps,
      actualRpe: set.actualRpe,
      durationSeconds: set.durationSeconds,
      distanceM: set.distanceM,
      completedAt: set.completedAt ? set.completedAt.toISOString() : null,
      note: set.note,
    });
    setsByExercise.set(set.workoutExerciseId, list);
  }

  const exercisesByWorkout = new Map<string, AnalyticsExercise[]>();
  for (const exercise of exerciseRows) {
    const list = exercisesByWorkout.get(exercise.workoutId) ?? [];
    list.push({
      id: exercise.id,
      exerciseId: exercise.exerciseId,
      loggedPosition: exercise.loggedPosition,
      snapshot: exercise.snapshot,
      primaryMuscles: catalogById.get(exercise.exerciseId ?? "")?.primaryMuscles ?? [],
      secondaryMuscles: catalogById.get(exercise.exerciseId ?? "")?.secondaryMuscles ?? [],
      restSeconds: exercise.restSeconds,
      notes: exercise.notes,
      sets: setsByExercise.get(exercise.id) ?? [],
    });
    exercisesByWorkout.set(exercise.workoutId, list);
  }

  return workoutRows.map((workout) => {
    const checkIn = checkInByWorkout.get(workout.id);
    const context: CheckInFields | null = checkIn
      ? {
          sleepHours: checkIn.sleepHours,
          sleepQuality: checkIn.sleepQuality,
          energy: checkIn.energy,
          mealTimingMinutes: checkIn.mealTimingMinutes,
          mealStatus: checkIn.mealStatus,
          caffeineUsed: checkIn.caffeineUsed,
          caffeineMg: checkIn.caffeineMg,
          stress: checkIn.stress,
          hydrationFeeling: checkIn.hydrationFeeling,
          soreness: checkIn.soreness,
          notes: checkIn.notes,
          tags: checkIn.tags,
        }
      : null;
    return {
      id: workout.id,
      title: workout.title,
      status: workout.status,
      sourceRoutineId: workout.sourceRoutineId,
      planSnapshot: workout.planSnapshot ?? null,
      startAt: workout.startAt.toISOString(),
      endAt: workout.endAt ? workout.endAt.toISOString() : null,
      timezone: workout.timezone,
      context,
      exercises: exercisesByWorkout.get(workout.id) ?? [],
      source: "real" as const,
    };
  });
}
