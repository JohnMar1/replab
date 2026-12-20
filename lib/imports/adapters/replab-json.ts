import { z } from "zod";
import { checkInInputSchema } from "../../context/check-ins";
import type { CheckInFields, WorkoutPlanSnapshot } from "../../types";
import {
  MAX_IMPORT_ISSUES,
  MAX_IMPORT_ROUTINES,
  MAX_IMPORT_SETS,
  MAX_IMPORT_WORKOUTS,
  type ImportAdapter,
  type ImportIssue,
  type ImportParseResult,
  type ParsedCheckIn,
  type ParsedImportDocument,
  type ParsedRoutine,
  type ParsedWorkout,
  type UnsupportedSection,
} from "../types";
import { isValidTimeZone } from "../time";

const METRICS = [
  "load",
  "reps",
  "weighted_bodyweight",
  "assisted_bodyweight",
  "duration",
  "distance_duration",
  "distance_load",
] as const;
const CONVENTIONS = ["total", "per_side", "per_dumbbell"] as const;
const SET_TYPES = ["warmup", "normal", "drop", "failure"] as const;
const MEAL_STATUSES = ["not_eaten", "light", "regular", "large", "prefer_not_to_say"] as const;

const isoDateTime = z.iso.datetime({ offset: true });
const setTypeSchema = z.enum(SET_TYPES);
const snapshotSchema = z.object({
  name: z.string().trim().min(1, "Exercise name is required.").max(120),
  equipment: z.string().trim().max(80).default(""),
  metric: z.enum(METRICS),
  convention: z.enum(CONVENTIONS).nullable(),
});
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => (value ? value : null));

const nullableInt = (min: number, max: number) =>
  z.number().int().min(min).max(max).nullable().default(null);
const nullableNumber = (min: number, max: number) =>
  z.number().finite().min(min).max(max).nullable().default(null);

const planSetSchema = z.object({
  setType: setTypeSchema,
  targetRepsMin: nullableInt(1, 100),
  targetRepsMax: nullableInt(1, 100),
  targetLoadKg: nullableNumber(0, 5000),
  targetRpe: nullableNumber(1, 10),
  targetDurationSeconds: nullableInt(0, 86_400),
  targetDistanceM: nullableNumber(0, 1_000_000),
});
const planExerciseSchema = z.object({
  exerciseId: z.string().trim().min(1).max(100),
  snapshot: snapshotSchema,
  restSeconds: nullableInt(0, 3600),
  notes: text(500),
  sets: z.array(planSetSchema).max(30),
});
const planSnapshotSchema = z
  .object({
    sourceRoutineId: z.string().trim().min(1).max(100).nullable().optional(),
    routineTitle: z.string().trim().min(1).max(120),
    capturedAt: isoDateTime,
    exercises: z.array(planExerciseSchema).max(30),
  })
  .nullable()
  .default(null);

const routineSetSchema = z.object({
  setIndex: z.number().int().min(0).max(100),
  setType: setTypeSchema.default("normal"),
  targetRepsMin: nullableInt(1, 100),
  targetRepsMax: nullableInt(1, 100),
  targetLoadKg: nullableNumber(0, 5000),
  targetRpe: nullableNumber(1, 10),
  targetDurationSeconds: nullableInt(0, 86_400),
  targetDistanceM: nullableNumber(0, 1_000_000),
});
const routineExerciseSchema = z.object({
  id: z.string().trim().min(1).max(100),
  exerciseId: z.string().trim().min(1).max(100),
  exerciseName: z.string().trim().min(1).max(120).optional(),
  exerciseMetric: z.enum(METRICS).optional(),
  loadConvention: z.enum(CONVENTIONS).nullable().optional(),
  exerciseEquipment: z.string().trim().max(80).optional(),
  position: z.number().int().min(0).max(100),
  restSeconds: nullableInt(0, 3600),
  notes: text(500),
  sets: z.array(routineSetSchema).max(30).default([]),
});
const routineSchema = z.object({
  id: z.string().trim().min(1).max(100),
  title: z.string().trim().min(1, "Routine title is required.").max(80),
  description: text(500).default(null),
  folder: text(60).default(null),
  archivedAt: isoDateTime.nullable().default(null),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
  exercises: z.array(routineExerciseSchema).max(30).default([]),
});

const workoutSetSchema = z
  .object({
    id: z.string().trim().min(1).max(100),
    setIndex: z.number().int().min(0).max(100),
    setType: setTypeSchema.default("normal"),
    targetRepsMin: nullableInt(1, 100),
    targetRepsMax: nullableInt(1, 100),
    targetLoadKg: nullableNumber(0, 5000),
    targetRpe: nullableNumber(1, 10),
    targetDurationSeconds: nullableInt(0, 86_400),
    targetDistanceM: nullableNumber(0, 1_000_000),
    actualLoadKg: nullableNumber(0, 2000),
    actualReps: nullableInt(0, 999),
    actualRpe: nullableNumber(1, 10),
    durationSeconds: nullableInt(0, 86_400),
    distanceM: nullableNumber(0, 1_000_000),
    completedAt: isoDateTime.nullable().default(null),
    note: text(300).default(null),
    createdAt: isoDateTime.optional(),
  })
  .superRefine((set, ctx) => {
    if (
      set.targetRepsMin !== null &&
      set.targetRepsMax !== null &&
      set.targetRepsMax < set.targetRepsMin
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["targetRepsMax"],
        message: "Max reps must be at least min reps.",
      });
    }
  });

const workoutExerciseSchema = z.object({
  id: z.string().trim().min(1).max(100),
  exerciseId: z.string().trim().min(1).max(100).nullable().default(null),
  loggedPosition: z.number().int().min(0).max(100).default(0),
  snapshot: snapshotSchema,
  restSeconds: nullableInt(0, 3600),
  notes: text(500).default(null),
  sets: z.array(workoutSetSchema).max(30).default([]),
});

const workoutSchema = z.object({
  id: z.string().trim().min(1).max(100),
  title: z.string().trim().min(1, "Workout title is required.").max(80),
  status: z.enum(["active", "completed", "abandoned"]),
  sourceRoutineId: z.string().trim().min(1).max(100).nullable().optional(),
  planSnapshot: planSnapshotSchema,
  startAt: isoDateTime,
  endAt: isoDateTime.nullable().default(null),
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .refine((value) => isValidTimeZone(value), "Unknown timezone."),
  version: z.number().int().min(1).optional(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
  exercises: z.array(workoutExerciseSchema).max(30).default([]),
});

const checkInExportSchema = z.object({
  id: z.string().trim().min(1).max(100),
  workoutId: z.string().trim().min(1).max(100).nullable().default(null),
  capturedAt: isoDateTime,
  retrospective: z.boolean().default(false),
  sleepHours: z.unknown().optional(),
  sleepQuality: z.unknown().optional(),
  energy: z.unknown().optional(),
  mealTimingMinutes: z.unknown().optional(),
  mealStatus: z.enum(MEAL_STATUSES).nullable().optional(),
  caffeineUsed: z.unknown().optional(),
  caffeineMg: z.unknown().optional(),
  stress: z.unknown().optional(),
  hydrationFeeling: z.unknown().optional(),
  soreness: z.unknown().optional(),
  notes: z.unknown().optional(),
  tags: z.unknown().optional(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
});

const bundleEnvelopeSchema = z.object({
  app: z.string(),
  schemaVersion: z.string(),
  routines: z.array(z.unknown()).default([]),
  workouts: z.array(z.unknown()).default([]),
  checkIns: z.array(z.unknown()).default([]),
  experiments: z.array(z.unknown()).default([]),
  consents: z.array(z.unknown()).default([]),
});

class IssueCollector {
  readonly issues: ImportIssue[] = [];
  private overflow = 0;

  add(path: string, message: string): void {
    if (this.issues.length >= MAX_IMPORT_ISSUES) {
      this.overflow += 1;
      return;
    }
    this.issues.push({ path, message });
  }

  get full(): boolean {
    return this.issues.length >= MAX_IMPORT_ISSUES;
  }

  finish(prefix = ""): ImportIssue[] {
    const result = this.issues.map((issue) => ({
      ...issue,
      path: prefix ? `${prefix}${issue.path ? `.${issue.path}` : ""}` : issue.path,
    }));
    if (this.overflow > 0) {
      result.push({
        path: prefix,
        message: `...and ${this.overflow} more issue${this.overflow === 1 ? "" : "s"} not shown.`,
      });
    }
    return result;
  }
}

function zodIssues(error: z.ZodError, prefix: string, collector: IssueCollector): void {
  for (const issue of error.issues) {
    const path = issue.path.map(String).join(".");
    collector.add(prefix ? `${prefix}.${path}` : path, issue.message);
  }
}

function validateWith<T>(
  schema: z.ZodType<T>,
  raw: unknown,
  prefix: string,
  collector: IssueCollector,
): T | null {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    zodIssues(parsed.error, prefix, collector);
    return null;
  }
  return parsed.data;
}

function normalizeCheckIn(
  raw: z.infer<typeof checkInExportSchema>,
  prefix: string,
  collector: IssueCollector,
): CheckInFields | null {
  const parsed = checkInInputSchema.safeParse({
    sleepHours: raw.sleepHours ?? null,
    sleepQuality: raw.sleepQuality ?? null,
    energy: raw.energy ?? null,
    mealTimingMinutes: raw.mealTimingMinutes ?? null,
    mealStatus: raw.mealStatus ?? null,
    caffeineUsed: raw.caffeineUsed ?? null,
    caffeineMg: raw.caffeineMg ?? null,
    stress: raw.stress ?? null,
    hydrationFeeling: raw.hydrationFeeling ?? null,
    soreness: raw.soreness ?? null,
    notes: raw.notes ?? null,
    tags: raw.tags ?? [],
  });
  if (!parsed.success) {
    zodIssues(parsed.error, prefix, collector);
    return null;
  }
  return parsed.data as CheckInFields;
}

function parseJson(content: string): { value: unknown; error: string | null } {
  try {
    return { value: JSON.parse(content), error: null };
  } catch {
    return { value: null, error: "The file is not valid JSON." };
  }
}

export const replabJsonAdapter: ImportAdapter = {
  id: "replab-json",
  label: "RepLab JSON backup",
  description: "Schema version 1 JSON exported from RepLab Settings.",
  format: "json",

  detect({ filename, content }) {
    if (/\.json$/i.test(filename)) return true;
    return content.trimStart().startsWith("{");
  },

  parse(content: string): ImportParseResult {
    const collector = new IssueCollector();
    const parsedFile = parseJson(content);
    if (parsedFile.error) {
      return { ok: false, issues: [{ path: "file", message: parsedFile.error }] };
    }

    const envelope = bundleEnvelopeSchema.safeParse(parsedFile.value);
    if (!envelope.success) {
      zodIssues(envelope.error, "", collector);
      return { ok: false, issues: collector.finish() };
    }
    if (envelope.data.app !== "RepLab") {
      collector.add("app", 'This JSON file is not a RepLab export (expected "app": "RepLab").');
    }
    if (envelope.data.schemaVersion !== "1") {
      collector.add(
        "schemaVersion",
        `Unsupported schemaVersion "${envelope.data.schemaVersion}". This version imports schemaVersion 1.`,
      );
    }
    if (collector.full) return { ok: false, issues: collector.finish() };

    const routinesRaw = envelope.data.routines;
    const workoutsRaw = envelope.data.workouts;
    const checkInsRaw = envelope.data.checkIns;
    const experimentsRaw = envelope.data.experiments;
    const consentsRaw = envelope.data.consents;

    if (routinesRaw.length > MAX_IMPORT_ROUTINES) {
      collector.add("routines", `A file can contain at most ${MAX_IMPORT_ROUTINES} routines.`);
    }
    if (workoutsRaw.length > MAX_IMPORT_WORKOUTS) {
      collector.add("workouts", `A file can contain at most ${MAX_IMPORT_WORKOUTS} workouts.`);
    }
    if (checkInsRaw.length > MAX_IMPORT_WORKOUTS) {
      collector.add("checkIns", `A file can contain at most ${MAX_IMPORT_WORKOUTS} check-ins.`);
    }
    if (collector.full) return { ok: false, issues: collector.finish() };

    const routines: ParsedRoutine[] = [];
    let totalSets = 0;

    routinesRaw.forEach((raw, index) => {
      if (collector.full) return;
      const prefix = `routines.${index}`;
      const parsed = validateWith(routineSchema, raw, prefix, collector);
      if (!parsed) return;
      let routineSets = 0;
      const exercises = parsed.exercises.map((exercise, exerciseIndex) => {
        const sets = exercise.sets
          .slice()
          .sort((a, b) => a.setIndex - b.setIndex)
          .map((set, setIndex) => {
            routineSets += 1;
            return {
              setIndex,
              setType: set.setType,
              targetRepsMin: set.targetRepsMin,
              targetRepsMax: set.targetRepsMax,
              targetLoadKg: set.targetLoadKg,
              targetRpe: set.targetRpe,
              targetDurationSeconds: set.targetDurationSeconds,
              targetDistanceM: set.targetDistanceM,
            };
          });
        return {
          sourceId: exercise.id,
          sourceExerciseId: exercise.exerciseId,
          snapshot:
            exercise.exerciseName && exercise.exerciseMetric
              ? {
                  name: exercise.exerciseName,
                  equipment: exercise.exerciseEquipment ?? "",
                  metric: exercise.exerciseMetric,
                  convention: exercise.loadConvention ?? null,
                }
              : null,
          position: exerciseIndex,
          restSeconds: exercise.restSeconds,
          notes: exercise.notes,
          sets,
        };
      });
      totalSets += routineSets;
      routines.push({
        sourceId: parsed.id,
        title: parsed.title,
        description: parsed.description,
        folder: parsed.folder,
        archivedAt: parsed.archivedAt,
        createdAt: parsed.createdAt,
        updatedAt: parsed.updatedAt,
        exercises,
      });
    });

    const workouts: ParsedWorkout[] = [];
    const skippedWorkouts: { title: string; status: string }[] = [];

    workoutsRaw.forEach((raw, index) => {
      if (collector.full) return;
      const prefix = `workouts.${index}`;
      const parsed = validateWith(workoutSchema, raw, prefix, collector);
      if (!parsed) return;

      if (parsed.endAt !== null && Date.parse(parsed.endAt) < Date.parse(parsed.startAt)) {
        collector.add(`${prefix}.endAt`, "Workout end must not be before its start.");
        return;
      }
      if (parsed.status !== "completed") {
        skippedWorkouts.push({ title: parsed.title, status: parsed.status });
        return;
      }

      let workoutSets = 0;
      const exercises = parsed.exercises.map((exercise) => {
        // Re-index after sorting so stored setIndex is dense and deterministic.
        const sets = exercise.sets
          .slice()
          .sort((a, b) => a.setIndex - b.setIndex)
          .map((set, setIndex) => {
            workoutSets += 1;
            return {
              sourceId: set.id,
              setIndex,
              setType: set.setType,
              targetRepsMin: set.targetRepsMin,
              targetRepsMax: set.targetRepsMax,
              targetLoadKg: set.targetLoadKg,
              targetRpe: set.targetRpe,
              targetDurationSeconds: set.targetDurationSeconds,
              targetDistanceM: set.targetDistanceM,
              actualLoadKg: set.actualLoadKg,
              actualReps: set.actualReps,
              actualRpe: set.actualRpe,
              durationSeconds: set.durationSeconds,
              distanceM: set.distanceM,
              completedAt: set.completedAt,
              note: set.note,
            };
          });
        return {
          sourceId: exercise.id,
          sourceExerciseId: exercise.exerciseId,
          snapshot: exercise.snapshot,
          restSeconds: exercise.restSeconds,
          notes: exercise.notes,
          sets,
        };
      });
      totalSets += workoutSets;
      workouts.push({
        sourceId: parsed.id,
        title: parsed.title,
        status: "completed",
        sourceRoutineId: parsed.sourceRoutineId ?? null,
        planSnapshot: parsed.planSnapshot as WorkoutPlanSnapshot | null,
        startAt: parsed.startAt,
        endAt: parsed.endAt,
        timezone: parsed.timezone,
        createdAt: parsed.createdAt,
        updatedAt: parsed.updatedAt,
        exercises,
      });
    });

    const checkIns: ParsedCheckIn[] = [];
    checkInsRaw.forEach((raw, index) => {
      if (collector.full) return;
      const prefix = `checkIns.${index}`;
      const parsed = validateWith(checkInExportSchema, raw, prefix, collector);
      if (!parsed) return;
      const fields = normalizeCheckIn(parsed, prefix, collector);
      if (!fields) return;
      checkIns.push({
        sourceId: parsed.id,
        sourceWorkoutId: parsed.workoutId,
        capturedAt: parsed.capturedAt,
        retrospective: parsed.retrospective,
        createdAt: parsed.createdAt,
        updatedAt: parsed.updatedAt,
        fields,
      });
    });

    if (totalSets > MAX_IMPORT_SETS) {
      collector.add(
        "workouts",
        `A file can contain at most ${MAX_IMPORT_SETS} sets (found ${totalSets}).`,
      );
    }

    if (collector.issues.length > 0) {
      return { ok: false, issues: collector.finish() };
    }

    const unsupported: UnsupportedSection[] = [];
    if (skippedWorkouts.length > 0) {
      unsupported.push({
        section: "workouts",
        label: "Active or abandoned workouts",
        count: skippedWorkouts.length,
        message:
          "Only completed workouts can be imported. Active and abandoned workouts in this file were skipped.",
      });
    }
    if (experimentsRaw.length > 0) {
      unsupported.push({
        section: "experiments",
        label: "Experiments",
        count: experimentsRaw.length,
        message:
          "Experiments and observation membership are not imported yet. Imported workouts remain available for new analyses.",
      });
    }
    if (consentsRaw.length > 0) {
      unsupported.push({
        section: "consents",
        label: "Consent history",
        count: consentsRaw.length,
        message:
          "Historical consent decisions are not copied. Importing check-ins records optional-context consent for this account when check-ins are created.",
      });
    }

    const warnings: string[] = [];

    const document: ParsedImportDocument = {
      routines,
      workouts,
      checkIns,
      unsupported,
      warnings,
    };
    return { ok: true, document };
  },
};
