import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { AppDb } from "../db";
import {
  checkIns,
  exercises,
  routineExercises,
  routines,
  routineSets,
  workoutExercises,
  workouts,
  workoutSets,
} from "../db/schema";
import { grantOptionalContextConsent } from "../context/consent";
import { listAccessibleExercises, type ExerciseDTO } from "../exercises/repository";
import type {
  CheckInFields,
  ExerciseMetric,
  ExerciseSnapshot,
  LoadConvention,
  MealStatus,
  PlanExerciseSnapshot,
} from "../types";
import {
  type ImportAdapter,
  type ImportAdapterContext,
  type ImportCommitResult,
  type ImportIssue,
  type ImportPlanCounts,
  type ImportPreview,
  type ImportPreviewRoutine,
  type ImportPreviewWorkout,
  type ParsedCheckIn,
  type ParsedImportDocument,
  type ParsedRoutine,
  type ParsedRoutineExercise,
  type ParsedWorkout,
  type ParsedWorkoutExercise,
  type UnsupportedSection,
} from "./types";

const PREVIEW_ITEMS_LIMIT = 20;

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function iso(value: Date | string): string {
  return new Date(value).toISOString();
}

function routineNaturalKey(title: string, createdAt: Date | string): string {
  return `${normalizeKey(title)}|${iso(createdAt)}`;
}

function workoutNaturalKey(title: string, startAt: Date | string): string {
  return `${normalizeKey(title)}|${iso(startAt)}`;
}

function unpairedCheckInKey(
  capturedAt: Date | string,
  sleepHours: number | null,
  energy: number | null,
  caffeineUsed: boolean | null,
  notes: string | null,
): string {
  return [
    iso(capturedAt),
    sleepHours ?? "",
    energy ?? "",
    caffeineUsed === null ? "" : caffeineUsed ? "1" : "0",
    notes ?? "",
  ].join("|");
}

interface ExistingState {
  routinesByKey: Map<string, string>;
  workoutsByKey: Map<string, string>;
  checkInsByWorkoutId: Map<string, string>;
  unpairedCheckInsByKey: Set<string>;
  exercisesById: Map<string, ExerciseDTO>;
  exercisesByName: Map<string, ExerciseDTO[]>;
}

async function loadExistingState(db: AppDb, userId: string): Promise<ExistingState> {
  const [routineRows, workoutRows, checkInRows, exerciseRows] = await Promise.all([
    db
      .select({ id: routines.id, title: routines.title, createdAt: routines.createdAt })
      .from(routines)
      .where(eq(routines.userId, userId)),
    db
      .select({ id: workouts.id, title: workouts.title, startAt: workouts.startAt })
      .from(workouts)
      .where(eq(workouts.userId, userId)),
    db
      .select({
        id: checkIns.id,
        workoutId: checkIns.workoutId,
        capturedAt: checkIns.capturedAt,
        sleepHours: checkIns.sleepHours,
        energy: checkIns.energy,
        caffeineUsed: checkIns.caffeineUsed,
        notes: checkIns.notes,
      })
      .from(checkIns)
      .where(eq(checkIns.userId, userId)),
    listAccessibleExercises(db, userId, { includeArchived: false }),
  ]);

  const routinesByKey = new Map<string, string>();
  for (const row of routineRows) {
    routinesByKey.set(routineNaturalKey(row.title, row.createdAt), row.id);
  }
  const workoutsByKey = new Map<string, string>();
  for (const row of workoutRows) {
    workoutsByKey.set(workoutNaturalKey(row.title, row.startAt), row.id);
  }
  const checkInsByWorkoutId = new Map<string, string>();
  const unpairedCheckInsByKey = new Set<string>();
  for (const row of checkInRows) {
    if (row.workoutId) {
      checkInsByWorkoutId.set(row.workoutId, row.id);
    } else {
      unpairedCheckInsByKey.add(
        unpairedCheckInKey(
          row.capturedAt,
          row.sleepHours,
          row.energy,
          row.caffeineUsed,
          row.notes,
        ),
      );
    }
  }

  const exercisesById = new Map<string, ExerciseDTO>();
  const exercisesByName = new Map<string, ExerciseDTO[]>();
  for (const exercise of exerciseRows) {
    exercisesById.set(exercise.id, exercise);
    const names = new Set(
      [exercise.name, ...exercise.aliases].map((name) => normalizeKey(name)).filter(Boolean),
    );
    for (const name of names) {
      const list = exercisesByName.get(name) ?? [];
      list.push(exercise);
      exercisesByName.set(name, list);
    }
  }

  return {
    routinesByKey,
    workoutsByKey,
    checkInsByWorkoutId,
    unpairedCheckInsByKey,
    exercisesById,
    exercisesByName,
  };
}

interface PlannedNewExercise {
  tempKey: string;
  id: string;
  name: string;
  metric: ExerciseMetric;
  convention: LoadConvention | null;
  equipment: string;
}

interface ResolvedExerciseRef {
  kind: "existing" | "new";
  /** Existing exercise id when kind is existing, planned temp key when new. */
  ref: string;
  name: string;
  metric: ExerciseMetric;
}

class ExerciseResolver {
  private readonly plannedByKey = new Map<string, ResolvedExerciseRef>();
  readonly newExercises: PlannedNewExercise[] = [];
  readonly existingIdsUsed = new Set<string>();

  constructor(private readonly state: ExistingState) {}

  private useExisting(exercise: ExerciseDTO): ResolvedExerciseRef {
    this.existingIdsUsed.add(exercise.id);
    return { kind: "existing", ref: exercise.id, name: exercise.name, metric: exercise.metric };
  }

  resolveExistingById(sourceExerciseId: string): ResolvedExerciseRef | null {
    const existing = this.state.exercisesById.get(sourceExerciseId);
    return existing ? this.useExisting(existing) : null;
  }

  resolveSnapshot(
    snapshot: ExerciseSnapshot,
    sourceExerciseId: string | null,
  ): ResolvedExerciseRef {
    if (sourceExerciseId) {
      const existing = this.state.exercisesById.get(sourceExerciseId);
      if (existing) return this.useExisting(existing);
    }
    const normalizedName = normalizeKey(snapshot.name);
    const candidates = this.state.exercisesByName.get(normalizedName) ?? [];
    const match = candidates.find(
      (candidate) =>
        candidate.metric === snapshot.metric && candidate.convention === snapshot.convention,
    );
    if (match) return this.useExisting(match);

    const plannedKey = `${normalizedName}|${snapshot.metric}|${snapshot.convention ?? ""}`;
    const planned = this.plannedByKey.get(plannedKey);
    if (planned) return planned;

    const tempKey = `new:${this.newExercises.length + 1}:${plannedKey}`;
    const id = randomUUID();
    this.newExercises.push({
      tempKey,
      id,
      name: snapshot.name,
      metric: snapshot.metric,
      convention: snapshot.convention,
      equipment: snapshot.equipment,
    });
    const ref: ResolvedExerciseRef = {
      kind: "new",
      ref: tempKey,
      name: snapshot.name,
      metric: snapshot.metric,
    };
    this.plannedByKey.set(plannedKey, ref);
    return ref;
  }
}

interface PlannedRoutine {
  source: ParsedRoutine;
  action: "create" | "duplicate" | "skip";
  /** Target id for create, existing id for duplicate (when known). */
  targetId: string | null;
  skipReason: string | null;
  note: string | null;
  exercises: { source: ParsedRoutineExercise; exercise: ResolvedExerciseRef }[];
}

interface PlannedWorkout {
  source: ParsedWorkout;
  action: "create" | "duplicate";
  targetId: string | null;
  exercises: { source: ParsedWorkoutExercise; exercise: ResolvedExerciseRef }[];
  /** Plan snapshot with exercise references resolved for this account. */
  planSnapshot: {
    sourceRoutineId: string | null;
    routineTitle: string;
    capturedAt: string;
    exercises: { source: PlanExerciseSnapshot; exercise: ResolvedExerciseRef }[];
  } | null;
}

type CheckInTarget =
  | { kind: "sourceWorkout" }
  | { kind: "existingWorkout"; workoutId: string }
  | { kind: "unpaired" };

interface PlannedCheckIn {
  source: ParsedCheckIn;
  action: "create" | "duplicate" | "skip";
  targetId: string | null;
  target: CheckInTarget;
  skipReason: string | null;
}

interface ImportPlan {
  newExercises: PlannedNewExercise[];
  existingExerciseCount: number;
  routines: PlannedRoutine[];
  workouts: PlannedWorkout[];
  checkIns: PlannedCheckIn[];
  warnings: string[];
  unsupported: UnsupportedSection[];
}

interface WorkoutLink {
  action: "create" | "duplicate";
  existingId: string | null;
}

async function buildImportPlan(
  db: AppDb,
  userId: string,
  document: ParsedImportDocument,
): Promise<ImportPlan> {
  const state = await loadExistingState(db, userId);
  const resolver = new ExerciseResolver(state);
  const warnings: string[] = [...document.warnings];
  const unsupported: UnsupportedSection[] = [...document.unsupported];

  const routineIdsByKey = new Map(state.routinesByKey);
  const routineIdBySourceId = new Map<string, string>();
  const routines: PlannedRoutine[] = [];

  for (const source of document.routines) {
    const key = routineNaturalKey(source.title, source.createdAt);
    if (routineIdsByKey.has(key)) {
      const existingId = routineIdsByKey.get(key) ?? null;
      if (existingId) routineIdBySourceId.set(source.sourceId, existingId);
      routines.push({
        source,
        action: "duplicate",
        targetId: existingId,
        skipReason: null,
        note: null,
        exercises: [],
      });
      continue;
    }

    if (source.exercises.length === 0) {
      routines.push({
        source,
        action: "skip",
        targetId: null,
        skipReason: "The routine has no exercises.",
        note: "The routine has no exercises.",
        exercises: [],
      });
      continue;
    }

    const resolved: { source: ParsedRoutineExercise; exercise: ResolvedExerciseRef }[] = [];
    let unknownExercises = 0;
    for (const exercise of source.exercises) {
      const match = exercise.snapshot
        ? resolver.resolveSnapshot(exercise.snapshot, exercise.sourceExerciseId)
        : resolver.resolveExistingById(exercise.sourceExerciseId);
      if (match) {
        resolved.push({ source: exercise, exercise: match });
      } else {
        unknownExercises += 1;
      }
    }
    if (resolved.length === 0) {
      const reason =
        "None of its exercise references match built-in or your own exercises, and the file has no exercise metadata for them.";
      routines.push({
        source,
        action: "skip",
        targetId: null,
        skipReason: reason,
        note: reason,
        exercises: [],
      });
      warnings.push(`Routine "${source.title}" was skipped: ${reason}`);
      continue;
    }

    const note =
      unknownExercises > 0
        ? `${unknownExercises} exercise${unknownExercises === 1 ? "" : "s"} with an unknown reference will be skipped.`
        : null;
    if (note) warnings.push(`Routine "${source.title}": ${note}`);
    const targetId = randomUUID();
    routineIdsByKey.set(key, targetId);
    routineIdBySourceId.set(source.sourceId, targetId);
    routines.push({
      source,
      action: "create",
      targetId,
      skipReason: null,
      note,
      exercises: resolved,
    });
  }

  const workoutIdsByKey = new Map(state.workoutsByKey);
  const workoutLinks = new Map<string, WorkoutLink>();
  const workouts: PlannedWorkout[] = [];

  for (const source of document.workouts) {
    const key = workoutNaturalKey(source.title, source.startAt);
    if (workoutIdsByKey.has(key)) {
      const duplicateTargetId = workoutIdsByKey.get(key) ?? null;
      workouts.push({
        source,
        action: "duplicate",
        targetId: duplicateTargetId,
        exercises: [],
        planSnapshot: null,
      });
      if (!workoutLinks.has(source.sourceId)) {
        workoutLinks.set(source.sourceId, {
          action: "duplicate",
          existingId: duplicateTargetId,
        });
      }
      continue;
    }

    const plannedExercises = source.exercises.map((exercise) => ({
      source: exercise,
      exercise: resolver.resolveSnapshot(exercise.snapshot, exercise.sourceExerciseId),
    }));
    const sourcePlan = source.planSnapshot;
    const planSnapshot: PlannedWorkout["planSnapshot"] = sourcePlan
      ? {
          // Never carry source-account ids into the target account's data.
          sourceRoutineId: sourcePlan.sourceRoutineId
            ? (routineIdBySourceId.get(sourcePlan.sourceRoutineId) ?? null)
            : null,
          routineTitle: sourcePlan.routineTitle,
          capturedAt: sourcePlan.capturedAt,
          exercises: sourcePlan.exercises.map((exercise) => ({
            source: exercise,
            exercise: resolver.resolveSnapshot(exercise.snapshot, exercise.exerciseId),
          })),
        }
      : null;
    const targetId = randomUUID();
    workoutIdsByKey.set(key, targetId);
    workoutLinks.set(source.sourceId, { action: "create", existingId: targetId });
    workouts.push({
      source,
      action: "create",
      targetId,
      exercises: plannedExercises,
      planSnapshot,
    });
  }

  const checkInsPlanned: PlannedCheckIn[] = [];
  const seenCheckInSourceWorkouts = new Set<string>();
  const plannedAttachedWorkouts = new Set<string>();
  const unpairedKeys = new Set(state.unpairedCheckInsByKey);

  for (const source of document.checkIns) {
    const base = {
      source,
      targetId: null as string | null,
      skipReason: null as string | null,
    };
    if (!source.sourceWorkoutId) {
      const key = unpairedCheckInKey(
        source.capturedAt,
        source.fields.sleepHours,
        source.fields.energy,
        source.fields.caffeineUsed,
        source.fields.notes,
      );
      if (unpairedKeys.has(key)) {
        checkInsPlanned.push({
          ...base,
          action: "duplicate",
          target: { kind: "unpaired" },
        });
        continue;
      }
      unpairedKeys.add(key);
      checkInsPlanned.push({
        ...base,
        action: "create",
        targetId: randomUUID(),
        target: { kind: "unpaired" },
      });
      continue;
    }

    const link = workoutLinks.get(source.sourceWorkoutId);
    if (!link) {
      checkInsPlanned.push({
        ...base,
        action: "skip",
        target: { kind: "unpaired" },
        skipReason: "Its workout is not part of this import.",
      });
      continue;
    }

    if (link.action === "create") {
      if (seenCheckInSourceWorkouts.has(source.sourceWorkoutId)) {
        checkInsPlanned.push({
          ...base,
          action: "duplicate",
          target: { kind: "sourceWorkout" },
        });
        continue;
      }
      seenCheckInSourceWorkouts.add(source.sourceWorkoutId);
      checkInsPlanned.push({
        ...base,
        action: "create",
        targetId: randomUUID(),
        target: { kind: "sourceWorkout" },
      });
      continue;
    }

    // Workout already exists (from an earlier import or this file).
    const existingWorkoutId = link.existingId;
    if (
      existingWorkoutId &&
      !state.checkInsByWorkoutId.has(existingWorkoutId) &&
      !plannedAttachedWorkouts.has(existingWorkoutId)
    ) {
      plannedAttachedWorkouts.add(existingWorkoutId);
      checkInsPlanned.push({
        ...base,
        action: "create",
        targetId: randomUUID(),
        target: { kind: "existingWorkout", workoutId: existingWorkoutId },
      });
      continue;
    }
    checkInsPlanned.push({
      ...base,
      action: "duplicate",
      target: { kind: "existingWorkout", workoutId: existingWorkoutId ?? "" },
    });
  }

  const skippedCheckIns = checkInsPlanned.filter((item) => item.action === "skip").length;
  if (skippedCheckIns > 0) {
    warnings.push(
      `${skippedCheckIns} check-in${skippedCheckIns === 1 ? " was" : "s were"} skipped because the related workout is not part of this import.`,
    );
  }

  return {
    newExercises: resolver.newExercises,
    existingExerciseCount: resolver.existingIdsUsed.size,
    routines,
    workouts,
    checkIns: checkInsPlanned,
    warnings,
    unsupported,
  };
}

function summarizeCounts(document: ParsedImportDocument, plan: ImportPlan): ImportPlanCounts {
  const routines = {
    total: document.routines.length,
    create: plan.routines.filter((item) => item.action === "create").length,
    duplicate: plan.routines.filter((item) => item.action === "duplicate").length,
    skipped: plan.routines.filter((item) => item.action === "skip").length,
  };
  const workouts = {
    total: document.workouts.length,
    create: plan.workouts.filter((item) => item.action === "create").length,
    duplicate: plan.workouts.filter((item) => item.action === "duplicate").length,
    skipped: 0,
  };
  const checkIns = {
    total: document.checkIns.length,
    create: plan.checkIns.filter((item) => item.action === "create").length,
    duplicate: plan.checkIns.filter((item) => item.action === "duplicate").length,
    skipped: plan.checkIns.filter((item) => item.action === "skip").length,
  };
  return {
    routines,
    workouts,
    checkIns,
    exercises: {
      resolved: plan.existingExerciseCount,
      toCreate: Array.from(new Set(plan.newExercises.map((exercise) => exercise.name))),
    },
  };
}

function previewRoutineItems(plan: ImportPlan): ImportPreviewRoutine[] {
  return plan.routines.slice(0, PREVIEW_ITEMS_LIMIT).map((item) => ({
    title: item.source.title,
    exerciseCount: item.action === "create" ? item.exercises.length : item.source.exercises.length,
    setCount:
      item.action === "create"
        ? item.exercises.reduce((sum, entry) => sum + entry.source.sets.length, 0)
        : item.source.exercises.reduce((sum, entry) => sum + entry.sets.length, 0),
    action: item.action,
    note: item.note,
  }));
}

function previewWorkoutItems(document: ParsedImportDocument, plan: ImportPlan): ImportPreviewWorkout[] {
  const checkInWorkoutIds = new Set(
    document.checkIns
      .map((checkIn) => checkIn.sourceWorkoutId)
      .filter((value): value is string => value !== null),
  );
  return plan.workouts.slice(0, PREVIEW_ITEMS_LIMIT).map((item) => ({
    title: item.source.title,
    startAt: item.source.startAt,
    timezone: item.source.timezone,
    exerciseCount: item.source.exercises.length,
    setCount: item.source.exercises.reduce((sum, exercise) => sum + exercise.sets.length, 0),
    hasCheckIn: checkInWorkoutIds.has(item.source.sourceId),
    action: item.action,
  }));
}

function previewErrorMessage(adapter: ImportAdapter, issues: ImportIssue[]): string {
  const first = issues[0];
  if (issues.length === 1 && first) {
    return `The file could not be read by the ${adapter.label} adapter: ${first.message}`;
  }
  return `The file could not be read by the ${adapter.label} adapter (${issues.length} issues found).`;
}

export interface ImportPreviewResponse {
  ok: true;
  mode: "preview";
  preview: ImportPreview;
}

export interface ImportErrorResponse {
  ok: false;
  error: string;
  issues?: ImportIssue[];
}

export async function previewImport(
  db: AppDb,
  user: { id: string; timezone: string },
  input: { adapter: ImportAdapter; content: string; filename: string },
): Promise<ImportPreviewResponse | ImportErrorResponse> {
  const context: ImportAdapterContext = {
    filename: input.filename,
    timezone: user.timezone || "UTC",
  };
  const parsed = input.adapter.parse(input.content, context);
  if (!parsed.ok) {
    return { ok: false, error: previewErrorMessage(input.adapter, parsed.issues), issues: parsed.issues };
  }

  const plan = await buildImportPlan(db, user.id, parsed.document);
  const counts = summarizeCounts(parsed.document, plan);
  const checkInsToCreate = counts.checkIns.create;
  const preview: ImportPreview = {
    adapter: { id: input.adapter.id, label: input.adapter.label },
    fileName: input.filename,
    counts,
    routines: previewRoutineItems(plan),
    workouts: previewWorkoutItems(parsed.document, plan),
    previewTruncated:
      plan.routines.length > PREVIEW_ITEMS_LIMIT || plan.workouts.length > PREVIEW_ITEMS_LIMIT,
    unsupported: plan.unsupported,
    warnings: plan.warnings,
    consentNotice:
      checkInsToCreate > 0
        ? `Importing ${checkInsToCreate} check-in${checkInsToCreate === 1 ? "" : "s"} will record optional-context consent for this account, the same as saving a check-in.`
        : null,
    canCommit:
      counts.routines.create + counts.workouts.create + counts.checkIns.create > 0,
  };
  return { ok: true, mode: "preview", preview };
}

export interface ImportCommitResponse {
  ok: true;
  mode: "commit";
  result: ImportCommitResult;
}

export async function commitImport(
  db: AppDb,
  user: { id: string; timezone: string },
  input: { adapter: ImportAdapter; content: string; filename: string },
): Promise<ImportCommitResponse | ImportErrorResponse> {
  const context: ImportAdapterContext = {
    filename: input.filename,
    timezone: user.timezone || "UTC",
  };
  const parsed = input.adapter.parse(input.content, context);
  if (!parsed.ok) {
    return { ok: false, error: previewErrorMessage(input.adapter, parsed.issues), issues: parsed.issues };
  }

  try {
    const result = await db.transaction(async (transaction) => {
      const tdb = transaction as unknown as AppDb;
      const plan = await buildImportPlan(tdb, user.id, parsed.document);
      const now = new Date();
      const adapter = { id: input.adapter.id, label: input.adapter.label };

      // 1. New custom exercises referenced by imported workouts.
      const newExerciseIdByTempKey = new Map<string, string>();
      if (plan.newExercises.length > 0) {
        await tdb.insert(exercises).values(
          plan.newExercises.map((exercise) => ({
            id: exercise.id,
            ownerId: user.id,
            slug: null,
            name: exercise.name,
            aliases: [] as string[],
            metric: exercise.metric,
            convention: exercise.convention,
            equipment: exercise.equipment,
            primaryMuscles: [] as string[],
            secondaryMuscles: [] as string[],
            instructions: null,
            createdAt: now,
            updatedAt: now,
          })),
        );
        for (const exercise of plan.newExercises) {
          newExerciseIdByTempKey.set(exercise.tempKey, exercise.id);
        }
      }

      // 2. Routines and their plans.
      const routineIdBySourceId = new Map<string, string>();
      let routinesCreated = 0;
      let routinesSkippedDuplicates = 0;
      let routinesSkipped = 0;
      for (const item of plan.routines) {
        if (item.action === "duplicate") {
          routinesSkippedDuplicates += 1;
          if (item.targetId && !routineIdBySourceId.has(item.source.sourceId)) {
            routineIdBySourceId.set(item.source.sourceId, item.targetId);
          }
          continue;
        }
        if (item.action === "skip") {
          routinesSkipped += 1;
          continue;
        }
        const routineId = item.targetId ?? randomUUID();
        await tdb.insert(routines).values({
          id: routineId,
          userId: user.id,
          title: item.source.title,
          description: item.source.description,
          folder: item.source.folder,
          archivedAt: item.source.archivedAt ? new Date(item.source.archivedAt) : null,
          createdAt: new Date(item.source.createdAt),
          updatedAt: new Date(item.source.updatedAt),
        });
        for (let position = 0; position < item.exercises.length; position += 1) {
          const entry = item.exercises[position];
          const routineExerciseId = randomUUID();
          const exerciseId =
            entry.exercise.kind === "existing"
              ? entry.exercise.ref
              : (newExerciseIdByTempKey.get(entry.exercise.ref) ?? null);
          if (!exerciseId) {
            throw new Error("Imported routine exercise could not resolve its exercise.");
          }
          await tdb.insert(routineExercises).values({
            id: routineExerciseId,
            routineId,
            exerciseId,
            position,
            restSeconds: entry.source.restSeconds,
            notes: entry.source.notes,
          });
          if (entry.source.sets.length > 0) {
            await tdb.insert(routineSets).values(
              entry.source.sets.map((set, index) => ({
                id: randomUUID(),
                routineExerciseId,
                setIndex: index,
                setType: set.setType,
                targetRepsMin: set.targetRepsMin,
                targetRepsMax: set.targetRepsMax,
                targetLoadKg: set.targetLoadKg,
                targetRpe: set.targetRpe,
                targetDurationSeconds: set.targetDurationSeconds,
                targetDistanceM: set.targetDistanceM,
              })),
            );
          }
        }
        routinesCreated += 1;
        if (!routineIdBySourceId.has(item.source.sourceId)) {
          routineIdBySourceId.set(item.source.sourceId, routineId);
        }
      }

      // 3. Workouts, their exercises and sets.
      const workoutIdBySourceId = new Map<string, string>();
      let workoutsCreated = 0;
      let workoutsSkippedDuplicates = 0;
      for (const item of plan.workouts) {
        if (item.action === "duplicate") {
          workoutsSkippedDuplicates += 1;
          if (item.targetId && !workoutIdBySourceId.has(item.source.sourceId)) {
            workoutIdBySourceId.set(item.source.sourceId, item.targetId);
          }
          continue;
        }
        const workoutId = item.targetId ?? randomUUID();
        const sourceRoutineId = item.source.sourceRoutineId
          ? (routineIdBySourceId.get(item.source.sourceRoutineId) ?? null)
          : null;
        const planSnapshot = item.planSnapshot
          ? {
              sourceRoutineId: item.planSnapshot.sourceRoutineId,
              routineTitle: item.planSnapshot.routineTitle,
              capturedAt: item.planSnapshot.capturedAt,
              exercises: item.planSnapshot.exercises.map((entry) => {
                const exerciseId =
                  entry.exercise.kind === "existing"
                    ? entry.exercise.ref
                    : newExerciseIdByTempKey.get(entry.exercise.ref);
                if (!exerciseId) {
                  throw new Error("Imported plan snapshot exercise could not resolve its exercise.");
                }
                return { ...entry.source, exerciseId };
              }),
            }
          : null;
        await tdb.insert(workouts).values({
          id: workoutId,
          userId: user.id,
          sourceRoutineId,
          title: item.source.title,
          planSnapshot,
          status: "completed",
          startAt: new Date(item.source.startAt),
          endAt: item.source.endAt ? new Date(item.source.endAt) : null,
          timezone: item.source.timezone,
          version: 1,
          createdAt: new Date(item.source.createdAt),
          updatedAt: new Date(item.source.updatedAt),
        });

        for (let exerciseIndex = 0; exerciseIndex < item.exercises.length; exerciseIndex += 1) {
          const entry = item.exercises[exerciseIndex];
          const exerciseId =
            entry.exercise.kind === "existing"
              ? entry.exercise.ref
              : (newExerciseIdByTempKey.get(entry.exercise.ref) ?? null);
          const workoutExerciseId = randomUUID();
          await tdb.insert(workoutExercises).values({
            id: workoutExerciseId,
            workoutId,
            exerciseId,
            loggedPosition: exerciseIndex,
            snapshot: entry.source.snapshot,
            restSeconds: entry.source.restSeconds,
            notes: entry.source.notes,
            createdAt: new Date(item.source.createdAt),
          });
          if (entry.source.sets.length > 0) {
            await tdb.insert(workoutSets).values(
              entry.source.sets.map((set) => ({
                id: randomUUID(),
                workoutExerciseId,
                setIndex: set.setIndex,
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
                completedAt: set.completedAt ? new Date(set.completedAt) : null,
                note: set.note,
                createdAt: new Date(item.source.createdAt),
              })),
            );
          }
        }
        workoutsCreated += 1;
        if (!workoutIdBySourceId.has(item.source.sourceId)) {
          workoutIdBySourceId.set(item.source.sourceId, workoutId);
        }
      }

      // 4. Check-ins follow their workouts (or remain unpaired).
      let checkInsCreated = 0;
      let checkInsSkippedDuplicates = 0;
      let checkInsSkipped = 0;
      for (const item of plan.checkIns) {
        if (item.action === "duplicate") {
          checkInsSkippedDuplicates += 1;
          continue;
        }
        if (item.action === "skip") {
          checkInsSkipped += 1;
          continue;
        }
        let workoutId: string | null = null;
        if (item.target.kind === "sourceWorkout") {
          workoutId = item.source.sourceWorkoutId
            ? (workoutIdBySourceId.get(item.source.sourceWorkoutId) ?? null)
            : null;
          if (!workoutId) {
            throw new Error("Imported check-in could not resolve its workout.");
          }
        } else if (item.target.kind === "existingWorkout") {
          workoutId = item.target.workoutId;
        }
        const fields: CheckInFields = item.source.fields;
        await tdb.insert(checkIns).values({
          id: item.targetId ?? randomUUID(),
          userId: user.id,
          workoutId,
          capturedAt: new Date(item.source.capturedAt),
          retrospective: item.source.retrospective,
          sleepHours: fields.sleepHours,
          sleepQuality: fields.sleepQuality,
          energy: fields.energy,
          mealTimingMinutes: fields.mealTimingMinutes,
          mealStatus: fields.mealStatus as MealStatus | null,
          caffeineUsed: fields.caffeineUsed,
          caffeineMg: fields.caffeineMg,
          stress: fields.stress,
          hydrationFeeling: fields.hydrationFeeling,
          soreness: fields.soreness,
          notes: fields.notes,
          tags: fields.tags,
          createdAt: new Date(item.source.createdAt),
          updatedAt: new Date(item.source.updatedAt),
        });
        checkInsCreated += 1;
      }

      let consentRecorded = false;
      if (checkInsCreated > 0) {
        await grantOptionalContextConsent(tdb, user.id, now);
        consentRecorded = true;
      }

      const result: ImportCommitResult = {
        adapter,
        fileName: input.filename,
        counts: {
          routinesCreated,
          routinesSkippedDuplicates,
          routinesSkipped,
          workoutsCreated,
          workoutsSkippedDuplicates,
          workoutsSkipped: 0,
          checkInsCreated,
          checkInsSkippedDuplicates,
          checkInsSkipped,
          exercisesCreated: plan.newExercises.map((exercise) => exercise.name),
        },
        unsupported: plan.unsupported,
        warnings: plan.warnings,
        consentRecorded,
      };
      return result;
    });

    return { ok: true, mode: "commit", result };
  } catch {
    return {
      ok: false,
      error: "Import failed before completing, so no records were saved. Please try again.",
    };
  }
}
