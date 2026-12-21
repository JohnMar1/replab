import type {
  CheckInFields,
  ExerciseSnapshot,
  SetType,
  WorkoutPlanSnapshot,
  WorkoutStatus,
} from "../types";

/** Normalized completed-workout shape shared by database analytics and demo fixtures. */
export interface AnalyticsSet {
  id: string;
  setIndex: number;
  setType: SetType;
  actualLoadKg: number | null;
  actualReps: number | null;
  actualRpe: number | null;
  durationSeconds: number | null;
  distanceM: number | null;
  completedAt: string | null;
  note: string | null;
}

export interface AnalyticsExercise {
  id: string;
  exerciseId: string | null;
  /** Zero-based position in the recorded workout log. */
  loggedPosition: number;
  snapshot: ExerciseSnapshot;
  /** Catalog metadata; absent/empty groups are treated as unmapped, not guessed. */
  primaryMuscles?: string[];
  secondaryMuscles?: string[];
  restSeconds?: number | null;
  notes?: string | null;
  sets: AnalyticsSet[];
}

export interface AnalyticsWorkout {
  id: string;
  title: string;
  status: WorkoutStatus;
  sourceRoutineId: string | null;
  planSnapshot: WorkoutPlanSnapshot | null;
  startAt: string;
  endAt: string | null;
  timezone: string;
  context: CheckInFields | null;
  exercises: AnalyticsExercise[];
  /** Distinguishes synthetic fixture rows from real user logs. */
  source: "real" | "sample";
}

export interface LocalDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}
