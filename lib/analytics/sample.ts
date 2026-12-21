import { syntheticWorkouts } from "../../fixtures/workouts.js";
import { builtInExercises } from "../exercises/builtin";
import type { ExerciseSnapshot } from "../types";
import type { AnalyticsWorkout } from "./types";

const exerciseById = new Map(builtInExercises.map((exercise) => [exercise.id, exercise]));

interface FixtureSet {
  id: string;
  type: "warmup" | "normal" | "drop" | "failure";
  load: number;
  reps: number;
  completedAt: string | null;
}

interface FixtureWorkout {
  id: string;
  title: string;
  startAt: string;
  endAt: string | null;
  timezone: string;
  context: {
    sleepHours?: number | null;
    energy?: number | null;
    caffeineUsed?: boolean | null;
    mealTimingMinutes?: number | null;
  } | null;
  exercises: {
    id: string;
    exerciseId: string;
    snapshot: ExerciseSnapshot;
    sets: FixtureSet[];
  }[];
}

/**
 * Public demo dataset: strictly synthetic fixtures mapped into the shared
 * analytics shape and explicitly tagged `source: "sample"`.
 */
export function loadSampleWorkouts(): AnalyticsWorkout[] {
  return (syntheticWorkouts as FixtureWorkout[]).map((workout) => ({
    id: workout.id,
    title: workout.title,
    status: "completed",
    sourceRoutineId: null,
    planSnapshot: null,
    startAt: workout.startAt,
    endAt: workout.endAt,
    timezone: workout.timezone,
    context: {
      sleepHours: workout.context?.sleepHours ?? null,
      sleepQuality: null,
      energy: workout.context?.energy ?? null,
      mealTimingMinutes: workout.context?.mealTimingMinutes ?? null,
      mealStatus: null,
      caffeineUsed: workout.context?.caffeineUsed ?? null,
      caffeineMg: null,
      stress: null,
      hydrationFeeling: null,
      soreness: null,
      notes: null,
      tags: [],
    },
    exercises: workout.exercises.map((exercise) => ({
      id: exercise.id,
      exerciseId: exercise.exerciseId,
      loggedPosition: 0,
      snapshot: exercise.snapshot,
      primaryMuscles: exerciseById.get(exercise.exerciseId)?.primaryMuscles ?? [],
      secondaryMuscles: exerciseById.get(exercise.exerciseId)?.secondaryMuscles ?? [],
      sets: exercise.sets.map((set, setIndex) => ({
        id: set.id,
        setIndex,
        setType: set.type,
        actualLoadKg: set.load,
        actualReps: set.reps,
        actualRpe: null,
        durationSeconds: null,
        distanceM: null,
        completedAt: set.completedAt,
        note: null,
      })),
    })),
    source: "sample",
  }));
}
