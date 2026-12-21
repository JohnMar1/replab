import { summarizeSession, type SessionSummary } from "../analytics/engine";
import type { AnalyticsWorkout } from "../analytics/types";
import type {
  ExerciseMetric,
  ExerciseSnapshot,
  ExperimentStatus,
  LoadConvention,
  MealStatus,
  SetType,
  Units,
  WorkoutStatus,
} from "../types";

export const EXPORT_APP = "RepLab";
export const EXPORT_SCHEMA_VERSION = "1";

export interface ExportUser {
  id: string;
  name: string;
  email: string;
  timezone: string;
  units: Units;
  weeklySessionGoal: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExportRoutineSet {
  id: string;
  setIndex: number;
  setType: SetType;
  targetRepsMin: number | null;
  targetRepsMax: number | null;
  targetLoadKg: number | null;
  targetRpe: number | null;
  targetDurationSeconds: number | null;
  targetDistanceM: number | null;
}

export interface ExportRoutineExercise {
  id: string;
  exerciseId: string;
  /** Exercise facts captured at export time so another account can resolve it. */
  exerciseName: string;
  exerciseMetric: ExerciseMetric;
  loadConvention: LoadConvention | null;
  exerciseEquipment: string;
  position: number;
  restSeconds: number | null;
  notes: string | null;
  sets: ExportRoutineSet[];
}

export interface ExportRoutine {
  id: string;
  title: string;
  description: string | null;
  folder: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  exercises: ExportRoutineExercise[];
}

export interface ExportWorkoutSet {
  id: string;
  setIndex: number;
  setType: SetType;
  targetRepsMin: number | null;
  targetRepsMax: number | null;
  targetLoadKg: number | null;
  targetRpe: number | null;
  targetDurationSeconds: number | null;
  targetDistanceM: number | null;
  actualLoadKg: number | null;
  actualReps: number | null;
  actualRpe: number | null;
  durationSeconds: number | null;
  distanceM: number | null;
  completedAt: string | null;
  note: string | null;
  createdAt: string;
}

export interface ExportWorkoutExercise {
  id: string;
  exerciseId: string | null;
  loggedPosition: number;
  snapshot: ExerciseSnapshot;
  restSeconds: number | null;
  notes: string | null;
  sets: ExportWorkoutSet[];
}

export interface ExportWorkout {
  id: string;
  title: string;
  status: WorkoutStatus;
  sourceRoutineId: string | null;
  planSnapshot: unknown;
  startAt: string;
  endAt: string | null;
  timezone: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  exercises: ExportWorkoutExercise[];
}

export interface ExportCheckIn {
  id: string;
  workoutId: string | null;
  capturedAt: string;
  retrospective: boolean;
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
  createdAt: string;
  updatedAt: string;
}

export interface ExportExperimentVersion {
  id: string;
  version: number;
  criteria: Record<string, unknown>;
  createdAt: string;
}

export interface ExportExperimentObservation {
  id: string;
  workoutId: string;
  criteriaVersion: number;
  included: boolean;
  reason: string | null;
  createdAt: string;
}

export interface ExportExperiment {
  id: string;
  title: string;
  question: string | null;
  factor: string;
  categories: Record<string, unknown>;
  exerciseId: string | null;
  outcome: string;
  filters: Record<string, unknown> | null;
  targetN: number | null;
  dateRangeStart: string | null;
  dateRangeEnd: string | null;
  registrationVersion: number;
  registeredAt: string;
  status: ExperimentStatus;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  versions: ExportExperimentVersion[];
  observations: ExportExperimentObservation[];
}

export interface ExportConsent {
  id: string;
  purpose: string;
  version: string;
  grantedAt: string | null;
  withdrawnAt: string | null;
}

export interface ExportBundle {
  app: typeof EXPORT_APP;
  schemaVersion: typeof EXPORT_SCHEMA_VERSION;
  exportedAt: string;
  user: ExportUser;
  counts: {
    routines: number;
    workouts: number;
    checkIns: number;
    experiments: number;
    consents: number;
  };
  routines: ExportRoutine[];
  workouts: ExportWorkout[];
  checkIns: ExportCheckIn[];
  experiments: ExportExperiment[];
  consents: ExportConsent[];
}

export type CsvDataset =
  | "workouts"
  | "sessions"
  | "routines"
  | "check-ins"
  | "experiments"
  | "consents";

export const CSV_DATASETS: CsvDataset[] = [
  "workouts",
  "sessions",
  "routines",
  "check-ins",
  "experiments",
  "consents",
];

export const CSV_DATASET_LABELS: Record<CsvDataset, string> = {
  workouts: "Workouts and sets",
  sessions: "Session summary",
  routines: "Routines and targets",
  "check-ins": "Check-ins and context",
  experiments: "Experiment criteria versions",
  consents: "Consent history",
};

/** Escapes one CSV cell and prevents spreadsheet formula injection. */
export function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text = typeof value === "object" ? JSON.stringify(value) : String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]|^\s|\s$/.test(text)) {
    text = `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

function csvRow(values: unknown[]): string {
  return values.map(csvEscape).join(",");
}

function criteriaValue(criteria: Record<string, unknown>, key: string): unknown {
  return criteria[key];
}

const WORKOUT_COLUMNS = [
  "workout_id",
  "workout_title",
  "workout_status",
  "workout_start_at",
  "workout_end_at",
  "workout_timezone",
  "workout_version",
  "source_routine_id",
  "exercise_position",
  "exercise_id",
  "exercise_name",
  "exercise_metric",
  "load_convention",
  "exercise_rest_seconds",
  "exercise_notes",
  "set_index",
  "set_type",
  "target_reps_min",
  "target_reps_max",
  "target_load_kg",
  "target_rpe",
  "target_duration_seconds",
  "target_distance_m",
  "actual_load_kg",
  "actual_reps",
  "actual_rpe",
  "duration_seconds",
  "distance_m",
  "completed_at",
  "set_note",
  "set_created_at",
];

function workoutRows(bundle: ExportBundle): unknown[][] {
  const rows: unknown[][] = [];
  for (const workout of bundle.workouts) {
    if (workout.exercises.length === 0) {
      rows.push([
        workout.id,
        workout.title,
        workout.status,
        workout.startAt,
        workout.endAt,
        workout.timezone,
        workout.version,
        workout.sourceRoutineId,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
      ]);
      continue;
    }
    for (const exercise of workout.exercises) {
      if (exercise.sets.length === 0) {
        rows.push([
          workout.id,
          workout.title,
          workout.status,
          workout.startAt,
          workout.endAt,
          workout.timezone,
          workout.version,
          workout.sourceRoutineId,
          exercise.loggedPosition,
          exercise.exerciseId,
          exercise.snapshot.name,
          exercise.snapshot.metric,
          exercise.snapshot.convention,
          exercise.restSeconds,
          exercise.notes,
          null,
          null,
          null,
          null,
          null,
          null,
          null,
          null,
          null,
          null,
          null,
          null,
          null,
          null,
          null,
          null,
        ]);
        continue;
      }
      for (const set of exercise.sets) {
        rows.push([
          workout.id,
          workout.title,
          workout.status,
          workout.startAt,
          workout.endAt,
          workout.timezone,
          workout.version,
          workout.sourceRoutineId,
          exercise.loggedPosition,
          exercise.exerciseId,
          exercise.snapshot.name,
          exercise.snapshot.metric,
          exercise.snapshot.convention,
          exercise.restSeconds,
          exercise.notes,
          set.setIndex,
          set.setType,
          set.targetRepsMin,
          set.targetRepsMax,
          set.targetLoadKg,
          set.targetRpe,
          set.targetDurationSeconds,
          set.targetDistanceM,
          set.actualLoadKg,
          set.actualReps,
          set.actualRpe,
          set.durationSeconds,
          set.distanceM,
          set.completedAt,
          set.note,
          set.createdAt,
        ]);
      }
    }
  }
  return rows;
}

const CHECK_IN_COLUMNS = [
  "check_in_id",
  "workout_id",
  "captured_at",
  "retrospective",
  "sleep_hours",
  "sleep_quality",
  "energy",
  "meal_timing_minutes",
  "meal_status",
  "caffeine_used",
  "caffeine_mg",
  "stress",
  "hydration_feeling",
  "soreness",
  "notes",
  "tags",
  "created_at",
  "updated_at",
];

function checkInRows(bundle: ExportBundle): unknown[][] {
  return bundle.checkIns.map((checkIn) => [
    checkIn.id,
    checkIn.workoutId,
    checkIn.capturedAt,
    checkIn.retrospective,
    checkIn.sleepHours,
    checkIn.sleepQuality,
    checkIn.energy,
    checkIn.mealTimingMinutes,
    checkIn.mealStatus,
    checkIn.caffeineUsed,
    checkIn.caffeineMg,
    checkIn.stress,
    checkIn.hydrationFeeling,
    checkIn.soreness,
    checkIn.notes,
    checkIn.tags.join("|"),
    checkIn.createdAt,
    checkIn.updatedAt,
  ]);
}

const EXPERIMENT_COLUMNS = [
  "experiment_id",
  "title",
  "question",
  "status",
  "registration_version",
  "version",
  "is_current_version",
  "factor",
  "categories",
  "exercise_key",
  "exercise_name",
  "exercise_metric",
  "load_convention",
  "outcome",
  "filters",
  "target_n",
  "date_range_start",
  "date_range_end",
  "timezone",
  "version_created_at",
  "registered_at",
  "archived_at",
];

function experimentRows(bundle: ExportBundle): unknown[][] {
  const rows: unknown[][] = [];
  for (const experiment of bundle.experiments) {
    for (const version of experiment.versions) {
      const criteria = version.criteria;
      rows.push([
        experiment.id,
        experiment.title,
        experiment.question,
        experiment.status,
        experiment.registrationVersion,
        version.version,
        version.version === experiment.registrationVersion,
        criteriaValue(criteria, "factor"),
        criteriaValue(criteria, "categories"),
        criteriaValue(criteria, "exerciseKey"),
        criteriaValue(criteria, "exerciseName"),
        criteriaValue(criteria, "metric"),
        criteriaValue(criteria, "convention"),
        criteriaValue(criteria, "outcome"),
        criteriaValue(criteria, "filters"),
        criteriaValue(criteria, "targetN"),
        criteriaValue(criteria, "dateRangeStart"),
        criteriaValue(criteria, "dateRangeEnd"),
        criteriaValue(criteria, "timezone"),
        version.createdAt,
        experiment.registeredAt,
        experiment.archivedAt,
      ]);
    }
  }
  return rows;
}

const CONSENT_COLUMNS = ["consent_id", "purpose", "version", "granted_at", "withdrawn_at"];

function consentRows(bundle: ExportBundle): unknown[][] {
  return bundle.consents.map((consent) => [
    consent.id,
    consent.purpose,
    consent.version,
    consent.grantedAt,
    consent.withdrawnAt,
  ]);
}

const ROUTINE_COLUMNS = [
  "routine_id",
  "routine_title",
  "routine_description",
  "routine_folder",
  "routine_archived_at",
  "routine_created_at",
  "routine_updated_at",
  "exercise_position",
  "exercise_id",
  "exercise_name",
  "exercise_metric",
  "load_convention",
  "exercise_equipment",
  "exercise_rest_seconds",
  "exercise_notes",
  "set_index",
  "set_type",
  "target_reps_min",
  "target_reps_max",
  "target_load_kg",
  "target_rpe",
  "target_duration_seconds",
  "target_distance_m",
];

function routineRows(bundle: ExportBundle): unknown[][] {
  const rows: unknown[][] = [];
  for (const routine of bundle.routines) {
    const base = [
      routine.id,
      routine.title,
      routine.description,
      routine.folder,
      routine.archivedAt,
      routine.createdAt,
      routine.updatedAt,
    ];
    if (routine.exercises.length === 0) {
      rows.push([...base, ...Array.from({ length: ROUTINE_COLUMNS.length - base.length }, () => null)]);
      continue;
    }
    for (const exercise of routine.exercises) {
      const exerciseBase = [
        ...base,
        exercise.position,
        exercise.exerciseId,
        exercise.exerciseName,
        exercise.exerciseMetric,
        exercise.loadConvention,
        exercise.exerciseEquipment,
        exercise.restSeconds,
        exercise.notes,
      ];
      if (exercise.sets.length === 0) {
        rows.push([
          ...exerciseBase,
          ...Array.from({ length: ROUTINE_COLUMNS.length - exerciseBase.length }, () => null),
        ]);
        continue;
      }
      for (const set of exercise.sets) {
        rows.push([
          ...exerciseBase,
          set.setIndex,
          set.setType,
          set.targetRepsMin,
          set.targetRepsMax,
          set.targetLoadKg,
          set.targetRpe,
          set.targetDurationSeconds,
          set.targetDistanceM,
        ]);
      }
    }
  }
  return rows;
}

const SESSION_COLUMNS = [
  "workout_id",
  "workout_title",
  "workout_status",
  "workout_start_at",
  "workout_end_at",
  "workout_timezone",
  "duration_seconds",
  "total_sets",
  "completed_sets",
  "working_sets",
  "warmup_sets",
  "drop_sets",
  "failure_sets",
  "incomplete_sets",
  "exercise_count",
  "volume_load_kg",
  "volume_excluded_sets",
  "check_in_id",
  "check_in_captured_at",
];

function sessionSummaryForExport(workout: ExportWorkout): SessionSummary {
  return summarizeSession({
    ...workout,
    context: null,
    source: "real",
  } as AnalyticsWorkout);
}

function sessionRows(bundle: ExportBundle): unknown[][] {
  const checkInByWorkout = new Map<string, ExportCheckIn>();
  for (const checkIn of bundle.checkIns) {
    if (checkIn.workoutId) checkInByWorkout.set(checkIn.workoutId, checkIn);
  }
  return bundle.workouts.map((workout) => {
    const summary = sessionSummaryForExport(workout);
    const checkIn = checkInByWorkout.get(workout.id);
    return [
      workout.id,
      workout.title,
      workout.status,
      workout.startAt,
      workout.endAt,
      workout.timezone,
      summary.durationSeconds,
      summary.totalSets,
      summary.completedSets,
      summary.workingSets,
      summary.warmupSets,
      summary.dropSets,
      summary.failureSets,
      summary.incompleteSets,
      summary.exerciseCount,
      summary.volumeKg,
      summary.volumeExcludedSets,
      checkIn?.id ?? null,
      checkIn?.capturedAt ?? null,
    ];
  });
}

/** Builds one UTF-8 CSV document. Every dataset is scoped to the bundle's user. */
export function buildCsv(bundle: ExportBundle, dataset: CsvDataset): string {
  let columns: string[];
  let rows: unknown[][];
  switch (dataset) {
    case "workouts":
      columns = WORKOUT_COLUMNS;
      rows = workoutRows(bundle);
      break;
    case "sessions":
      columns = SESSION_COLUMNS;
      rows = sessionRows(bundle);
      break;
    case "routines":
      columns = ROUTINE_COLUMNS;
      rows = routineRows(bundle);
      break;
    case "check-ins":
      columns = CHECK_IN_COLUMNS;
      rows = checkInRows(bundle);
      break;
    case "experiments":
      columns = EXPERIMENT_COLUMNS;
      rows = experimentRows(bundle);
      break;
    case "consents":
      columns = CONSENT_COLUMNS;
      rows = consentRows(bundle);
      break;
  }
  return [csvRow(columns), ...rows.map(csvRow)].join("\r\n") + "\r\n";
}

export function exportFilename(
  format: "json" | "csv",
  dataset: CsvDataset | null,
  exportedAt: string,
): string {
  const date = exportedAt.slice(0, 10);
  if (format === "json") return `replab-export-${date}.json`;
  return `replab-${dataset ?? "export"}-${date}.csv`;
}

export function buildJson(bundle: ExportBundle): string {
  return JSON.stringify(bundle, null, 2) + "\n";
}
