export type ExerciseMetric =
  | "load"
  | "reps"
  | "weighted_bodyweight"
  | "assisted_bodyweight"
  | "duration"
  | "distance_duration"
  | "distance_load";

export type LoadConvention = "total" | "per_side" | "per_dumbbell";

export type Units = "kg" | "lb";

export type SetType = "warmup" | "normal" | "drop" | "failure";

export type WorkoutStatus = "active" | "completed" | "abandoned";

export type ExperimentStatus = "active" | "archived";

export type MealStatus = "not_eaten" | "light" | "regular" | "large" | "prefer_not_to_say";

/** Immutable exercise facts captured on a workout at start time. */
export interface ExerciseSnapshot {
  name: string;
  equipment: string;
  metric: ExerciseMetric;
  convention: LoadConvention | null;
}

/** Targets copied from a routine plan into a workout snapshot. */
export interface PlanSetTarget {
  setType: SetType;
  targetRepsMin: number | null;
  targetRepsMax: number | null;
  targetLoadKg: number | null;
  targetRpe: number | null;
  targetDurationSeconds: number | null;
  targetDistanceM: number | null;
}

export interface PlanExerciseSnapshot {
  exerciseId: string;
  snapshot: ExerciseSnapshot;
  restSeconds: number | null;
  notes: string | null;
  sets: PlanSetTarget[];
}

/** Immutable historical snapshot of the routine plan at workout start. */
export interface WorkoutPlanSnapshot {
  sourceRoutineId: string | null;
  routineTitle: string;
  capturedAt: string;
  exercises: PlanExerciseSnapshot[];
}

/** Context values as persisted. `null` always means unknown. */
export interface CheckInFields {
  sleepHours: number | null;
  sleepQuality: number | null;
  energy: number | null;
  mealTimingMinutes: number | null;
  mealStatus: MealStatus | null;
  caffeineUsed: boolean | null;
  caffeineMg: number | null;
  stress: number | null;
  hydrationFeeling: number | null;
  soreness: number | null;
  notes: string | null;
  tags: string[];
}

export const EMPTY_CHECK_IN: CheckInFields = {
  sleepHours: null,
  sleepQuality: null,
  energy: null,
  mealTimingMinutes: null,
  mealStatus: null,
  caffeineUsed: null,
  caffeineMg: null,
  stress: null,
  hydrationFeeling: null,
  soreness: null,
  notes: null,
  tags: [],
};

export const TARGET_ORDINAL = { min: 1, max: 5 } as const;
