import type {
  CheckInFields,
  ExerciseMetric,
  ExerciseSnapshot,
  LoadConvention,
  SetType,
  WorkoutPlanSnapshot,
} from "../types";

/** Hard cap for one uploaded import file (bytes of UTF-8 text). */
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export const MAX_IMPORT_ISSUES = 50;
export const MAX_IMPORT_ROUTINES = 200;
export const MAX_IMPORT_WORKOUTS = 2500;
export const MAX_IMPORT_SETS = 20_000;
export const MAX_IMPORT_CSV_ROWS = 20_000;

export interface ImportIssue {
  path: string;
  message: string;
}

export interface UnsupportedSection {
  section: string;
  label: string;
  count: number;
  message: string;
}

export interface ParsedRoutineSet {
  setIndex: number;
  setType: SetType;
  targetRepsMin: number | null;
  targetRepsMax: number | null;
  targetLoadKg: number | null;
  targetRpe: number | null;
  targetDurationSeconds: number | null;
  targetDistanceM: number | null;
}

export interface ParsedRoutineExercise {
  sourceId: string;
  sourceExerciseId: string;
  snapshot: ExerciseSnapshot | null;
  position: number;
  restSeconds: number | null;
  notes: string | null;
  sets: ParsedRoutineSet[];
}

export interface ParsedRoutine {
  sourceId: string;
  title: string;
  description: string | null;
  folder: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  exercises: ParsedRoutineExercise[];
}

export interface ParsedWorkoutSet {
  sourceId: string;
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
}

export interface ParsedWorkoutExercise {
  sourceId: string;
  /** Source exercise id from the file; may belong to another account or catalog. */
  sourceExerciseId: string | null;
  snapshot: ExerciseSnapshot;
  restSeconds: number | null;
  notes: string | null;
  sets: ParsedWorkoutSet[];
}

export interface ParsedWorkout {
  sourceId: string;
  title: string;
  status: "completed";
  sourceRoutineId: string | null;
  planSnapshot: WorkoutPlanSnapshot | null;
  startAt: string;
  endAt: string | null;
  timezone: string;
  createdAt: string;
  updatedAt: string;
  exercises: ParsedWorkoutExercise[];
}

export interface ParsedCheckIn {
  sourceId: string;
  sourceWorkoutId: string | null;
  capturedAt: string;
  retrospective: boolean;
  createdAt: string;
  updatedAt: string;
  fields: CheckInFields;
}

export interface ParsedImportDocument {
  routines: ParsedRoutine[];
  workouts: ParsedWorkout[];
  checkIns: ParsedCheckIn[];
  unsupported: UnsupportedSection[];
  warnings: string[];
}

export type ImportParseResult =
  | { ok: true; document: ParsedImportDocument }
  | { ok: false; issues: ImportIssue[] };

export type ImportFormat = "json" | "csv";

export interface ImportAdapterContext {
  filename: string;
  timezone: string;
}

export interface ImportAdapter {
  id: string;
  label: string;
  description: string;
  format: ImportFormat;
  detect(input: { filename: string; content: string }): boolean;
  parse(content: string, context: ImportAdapterContext): ImportParseResult;
}

export interface ImportPlanCounts {
  routines: { total: number; create: number; duplicate: number; skipped: number };
  workouts: { total: number; create: number; duplicate: number; skipped: number };
  checkIns: { total: number; create: number; duplicate: number; skipped: number };
  exercises: { resolved: number; toCreate: string[] };
}

export interface ImportPreviewRoutine {
  title: string;
  exerciseCount: number;
  setCount: number;
  action: "create" | "duplicate" | "skip";
  note: string | null;
}

export interface ImportPreviewWorkout {
  title: string;
  startAt: string;
  timezone: string;
  exerciseCount: number;
  setCount: number;
  hasCheckIn: boolean;
  action: "create" | "duplicate";
}

export interface ImportPreview {
  adapter: { id: string; label: string };
  fileName: string;
  counts: ImportPlanCounts;
  routines: ImportPreviewRoutine[];
  workouts: ImportPreviewWorkout[];
  previewTruncated: boolean;
  unsupported: UnsupportedSection[];
  warnings: string[];
  consentNotice: string | null;
  canCommit: boolean;
}

export interface ImportCommitResult {
  adapter: { id: string; label: string };
  fileName: string;
  counts: {
    routinesCreated: number;
    routinesSkippedDuplicates: number;
    routinesSkipped: number;
    workoutsCreated: number;
    workoutsSkippedDuplicates: number;
    workoutsSkipped: number;
    checkInsCreated: number;
    checkInsSkippedDuplicates: number;
    checkInsSkipped: number;
    exercisesCreated: string[];
  };
  unsupported: UnsupportedSection[];
  warnings: string[];
  consentRecorded: boolean;
}

export type { ExerciseMetric, LoadConvention };
