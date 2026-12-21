import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { AppDb } from "../db";
import {
  checkIns,
  exercises,
  workoutExercises,
  workoutSets,
  workouts,
} from "../db/schema";
import { getRoutineDetail } from "../routines/service";
import type {
  ExerciseSnapshot,
  PlanExerciseSnapshot,
  PlanSetTarget,
  WorkoutPlanSnapshot,
} from "../types";
import {
  workoutSyncSchema,
  type WorkoutExerciseInput,
  type WorkoutSetInput,
} from "../validation/workouts";
import { getSetCompletionIssue } from "./validation";

/* -------------------------------------------------------------------------- */
/* DTOs                                                                       */
/* -------------------------------------------------------------------------- */

export interface WorkoutSetDTO {
  id: string;
  setIndex: number;
  setType: WorkoutSetInput["setType"];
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

export interface WorkoutExerciseDTO {
  id: string;
  exerciseId: string | null;
  loggedPosition: number;
  snapshot: ExerciseSnapshot;
  restSeconds: number | null;
  notes: string | null;
  sets: WorkoutSetDTO[];
}

export interface WorkoutDetail {
  id: string;
  title: string;
  status: "active" | "completed" | "abandoned";
  sourceRoutineId: string | null;
  sourceIntegrationId: string | null;
  planSnapshot: WorkoutPlanSnapshot | null;
  startAt: string;
  endAt: string | null;
  timezone: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  exercises: WorkoutExerciseDTO[];
}

export type StartWorkoutResult =
  | { ok: true; workoutId: string; resumed: boolean }
  | { ok: false; code: "not_found" | "validation"; error: string };

export type WorkoutMutationResult =
  | { ok: true; workout: WorkoutDetail }
  | { ok: false; code: "validation"; error: string }
  | { ok: false; code: "not_found"; error: string }
  | { ok: false; code: "conflict" | "not_active"; error: string; workout: WorkoutDetail };

class WorkoutValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkoutValidationError";
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/* -------------------------------------------------------------------------- */
/* Mapping                                                                    */
/* -------------------------------------------------------------------------- */

export async function getWorkoutDetail(
  db: AppDb,
  userId: string,
  workoutId: string,
): Promise<WorkoutDetail | null> {
  if (!isUuid(workoutId)) return null;
  const [workout] = await db
    .select()
    .from(workouts)
    .where(and(eq(workouts.id, workoutId), eq(workouts.userId, userId)))
    .limit(1);
  if (!workout) return null;

  const exerciseRows = await db
    .select()
    .from(workoutExercises)
    .where(eq(workoutExercises.workoutId, workoutId))
    .orderBy(asc(workoutExercises.loggedPosition));

  const exerciseRowIds = exerciseRows.map((row) => row.id);
  const setRows = exerciseRowIds.length
    ? await db
        .select()
        .from(workoutSets)
        .where(inArray(workoutSets.workoutExerciseId, exerciseRowIds))
        .orderBy(asc(workoutSets.setIndex))
    : [];

  const setsByExercise = new Map<string, WorkoutSetDTO[]>();
  for (const set of setRows) {
    const list = setsByExercise.get(set.workoutExerciseId) ?? [];
    list.push({
      id: set.id,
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
      completedAt: set.completedAt ? set.completedAt.toISOString() : null,
      note: set.note,
    });
    setsByExercise.set(set.workoutExerciseId, list);
  }

  return {
    id: workout.id,
    title: workout.title,
    status: workout.status,
    sourceRoutineId: workout.sourceRoutineId,
    sourceIntegrationId: workout.sourceIntegrationId,
    planSnapshot: workout.planSnapshot ?? null,
    startAt: workout.startAt.toISOString(),
    endAt: workout.endAt ? workout.endAt.toISOString() : null,
    timezone: workout.timezone,
    version: workout.version,
    createdAt: workout.createdAt.toISOString(),
    updatedAt: workout.updatedAt.toISOString(),
    exercises: exerciseRows.map((row) => ({
      id: row.id,
      exerciseId: row.exerciseId,
      loggedPosition: row.loggedPosition,
      snapshot: row.snapshot,
      restSeconds: row.restSeconds,
      notes: row.notes,
      sets: setsByExercise.get(row.id) ?? [],
    })),
  };
}

/* -------------------------------------------------------------------------- */
/* Start / finish / abandon                                                   */
/* -------------------------------------------------------------------------- */

export interface StartWorkoutOptions {
  routineId?: string | null;
  title?: string | null;
}

/**
 * Starts a workout from a routine snapshot or as an empty session. At most one
 * active workout exists per user, so starting again resumes the current draft
 * instead of creating a duplicate.
 */
export async function startWorkout(
  db: AppDb,
  user: { id: string; timezone: string },
  options: StartWorkoutOptions = {},
): Promise<StartWorkoutResult> {
  const [active] = await db
    .select({ id: workouts.id })
    .from(workouts)
    .where(and(eq(workouts.userId, user.id), eq(workouts.status, "active")))
    .limit(1);
  if (active) {
    return { ok: true, workoutId: active.id, resumed: true };
  }

  const routineId = options.routineId?.trim() || null;
  const routine = routineId ? await getRoutineDetail(db, user.id, routineId) : null;
  if (routineId && !routine) {
    return { ok: false, code: "not_found", error: "Routine not found." };
  }
  if (routine?.archivedAt) {
    return {
      ok: false,
      code: "validation",
      error: "This routine is archived. Restore it before starting a workout.",
    };
  }

  const customTitle = options.title?.trim();
  const title = (customTitle || routine?.title || "Open session").slice(0, 80);
  const now = new Date();

  const planExercises: PlanExerciseSnapshot[] = (routine?.exercises ?? []).map((item) => ({
    exerciseId: item.exerciseId,
    snapshot: { ...item.snapshot },
    restSeconds: item.restSeconds,
    notes: item.notes,
    sets: item.sets.map(
      (set): PlanSetTarget => ({
        setType: set.setType,
        targetRepsMin: set.targetRepsMin,
        targetRepsMax: set.targetRepsMax,
        targetLoadKg: set.targetLoadKg,
        targetRpe: set.targetRpe,
        targetDurationSeconds: set.targetDurationSeconds,
        targetDistanceM: set.targetDistanceM,
      }),
    ),
  }));

  const planSnapshot: WorkoutPlanSnapshot = {
    sourceRoutineId: routine?.id ?? null,
    routineTitle: title,
    capturedAt: now.toISOString(),
    exercises: planExercises,
  };

  const workoutId = randomUUID();
  try {
    await db.transaction(async (tx) => {
      const tdb = tx as unknown as AppDb;
      await tdb.insert(workouts).values({
        id: workoutId,
        userId: user.id,
        sourceRoutineId: routine?.id ?? null,
        title,
        planSnapshot,
        status: "active",
        startAt: now,
        endAt: null,
        timezone: user.timezone || "UTC",
        version: 1,
      });

      for (const [position, item] of (routine?.exercises ?? []).entries()) {
        const workoutExerciseId = randomUUID();
        await tdb.insert(workoutExercises).values({
          id: workoutExerciseId,
          workoutId,
          exerciseId: item.exerciseId,
          loggedPosition: position,
          snapshot: { ...item.snapshot },
          restSeconds: item.restSeconds,
          notes: item.notes,
        });
        for (const [setIndex, set] of item.sets.entries()) {
          await tdb.insert(workoutSets).values({
            id: randomUUID(),
            workoutExerciseId,
            setIndex,
            setType: set.setType,
            targetRepsMin: set.targetRepsMin,
            targetRepsMax: set.targetRepsMax,
            targetLoadKg: set.targetLoadKg,
            targetRpe: set.targetRpe,
            targetDurationSeconds: set.targetDurationSeconds,
            targetDistanceM: set.targetDistanceM,
            completedAt: null,
          });
        }
      }
    });
    return { ok: true, workoutId, resumed: false };
  } catch (error) {
    // A concurrent start may have won the partial unique index race.
    const [existing] = await db
      .select({ id: workouts.id })
      .from(workouts)
      .where(and(eq(workouts.userId, user.id), eq(workouts.status, "active")))
      .limit(1);
    if (existing) {
      return { ok: true, workoutId: existing.id, resumed: true };
    }
    throw error;
  }
}

async function setWorkoutStatus(
  db: AppDb,
  userId: string,
  workoutId: string,
  status: "completed" | "abandoned",
  expectedVersion: number,
): Promise<WorkoutMutationResult> {
  if (!isUuid(workoutId)) {
    return { ok: false, code: "not_found", error: "Workout not found." };
  }
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    return { ok: false, code: "validation", error: "Invalid workout version." };
  }

  const outcome = await db.transaction(async (tx) => {
    const tdb = tx as unknown as AppDb;
    const [current] = await tdb
      .select({ status: workouts.status, version: workouts.version })
      .from(workouts)
      .where(and(eq(workouts.id, workoutId), eq(workouts.userId, userId)))
      .limit(1);
    if (!current) return { kind: "not_found" as const };
    if (current.status !== "active") return { kind: "not_active" as const };
    if (current.version !== expectedVersion) return { kind: "conflict" as const };

    const now = new Date();
    const updated = await tdb
      .update(workouts)
      .set({
        status,
        endAt: status === "completed" ? now : null,
        version: sql`${workouts.version} + 1`,
        lastMutationId: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(workouts.id, workoutId),
          eq(workouts.userId, userId),
          eq(workouts.status, "active"),
          eq(workouts.version, expectedVersion),
        ),
      )
      .returning({ version: workouts.version });
    if (updated.length === 0) return { kind: "conflict" as const };
    return { kind: "ok" as const };
  });

  if (outcome.kind === "ok") {
    const workout = await getWorkoutDetail(db, userId, workoutId);
    if (!workout) return { ok: false, code: "not_found", error: "Workout not found." };
    return { ok: true, workout };
  }
  if (outcome.kind === "not_found") {
    return { ok: false, code: "not_found", error: "Workout not found." };
  }
  const workout = await getWorkoutDetail(db, userId, workoutId);
  if (!workout) return { ok: false, code: "not_found", error: "Workout not found." };
  if (outcome.kind === "not_active") {
    return {
      ok: false,
      code: "not_active",
      error: "This workout is no longer active.",
      workout,
    };
  }
  return {
    ok: false,
    code: "conflict",
    error: "This workout was updated in another session. Reload the latest saved version.",
    workout,
  };
}

export async function finishWorkout(
  db: AppDb,
  userId: string,
  workoutId: string,
  expectedVersion: number,
): Promise<WorkoutMutationResult> {
  return setWorkoutStatus(db, userId, workoutId, "completed", expectedVersion);
}

export async function abandonWorkout(
  db: AppDb,
  userId: string,
  workoutId: string,
  expectedVersion: number,
): Promise<WorkoutMutationResult> {
  return setWorkoutStatus(db, userId, workoutId, "abandoned", expectedVersion);
}

/* -------------------------------------------------------------------------- */
/* Autosave sync                                                              */
/* -------------------------------------------------------------------------- */

interface ResolvedExercise {
  input: WorkoutExerciseInput;
  snapshot: ExerciseSnapshot;
}

/**
 * Saves a full workout draft with optimistic concurrency. Used for active
 * autosave (`mode: "active"`) and deliberate edits to completed sessions
 * (`mode: "completed"`). `mutationId` makes retries of the same request
 * idempotent: repeating an already-applied mutation returns the current state
 * without writing again.
 */
async function saveWorkoutState(
  db: AppDb,
  userId: string,
  workoutId: string,
  rawInput: unknown,
  mode: "active" | "completed",
): Promise<WorkoutMutationResult> {
  if (!isUuid(workoutId)) {
    return { ok: false, code: "not_found", error: "Workout not found." };
  }
  const expectedStatus = mode === "active" ? "active" : "completed";
  const [current] = await db
    .select({ status: workouts.status, sourceIntegrationId: workouts.sourceIntegrationId })
    .from(workouts)
    .where(and(eq(workouts.id, workoutId), eq(workouts.userId, userId)))
    .limit(1);
  if (!current) {
    return { ok: false, code: "not_found", error: "Workout not found." };
  }
  if (current.sourceIntegrationId) {
    return {
      ok: false,
      code: "validation",
      error: "Hevy-imported workouts are read-only. Add or edit RepLab context separately.",
    };
  }
  if (current.status !== expectedStatus) {
    if (mode === "completed") {
      return {
        ok: false,
        code: "validation",
        error:
          current.status === "abandoned"
            ? "Abandoned workouts cannot be edited."
            : "Finish the active workout before editing it here.",
      };
    }
    const workout = await getWorkoutDetail(db, userId, workoutId);
    if (!workout) return { ok: false, code: "not_found", error: "Workout not found." };
    return {
      ok: false,
      code: "not_active",
      error: "This workout is no longer active.",
      workout,
    };
  }

  const parsed = workoutSyncSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: "validation",
      error: parsed.error.issues[0]?.message ?? "Check the workout and try again.",
    };
  }
  const input = parsed.data;

  const existingRows = await db
    .select()
    .from(workoutExercises)
    .where(eq(workoutExercises.workoutId, workoutId));
  const existingById = new Map(existingRows.map((row) => [row.id, row]));

  const referencedExerciseIds = [...new Set(input.exercises.map((item) => item.exerciseId))];
  const catalogRows = referencedExerciseIds.length
    ? await db.select().from(exercises).where(inArray(exercises.id, referencedExerciseIds))
    : [];
  const catalogById = new Map(
    catalogRows
      .filter((row) => row.ownerId === null || row.ownerId === userId)
      .map((row) => [row.id, row]),
  );

  let resolved: ResolvedExercise[];
  try {
    resolved = input.exercises.map((exercise) => {
      const existing = existingById.get(exercise.id);
      let snapshot: ExerciseSnapshot;
      if (existing && existing.exerciseId === exercise.exerciseId) {
        // Preserve the historical snapshot captured when this exercise was added.
        snapshot = existing.snapshot;
      } else {
        const row = catalogById.get(exercise.exerciseId);
        if (!row || row.archivedAt !== null) {
          throw new WorkoutValidationError(
            "One of the selected exercises is unavailable. Refresh and add it again.",
          );
        }
        snapshot = {
          name: row.name,
          equipment: row.equipment,
          metric: row.metric,
          convention: row.convention,
        };
      }

      exercise.sets.forEach((set, setIndex) => {
        if (set.completedAt === null) return;
        const issue = getSetCompletionIssue(snapshot.metric, {
          actualLoadKg: set.actualLoadKg,
          actualReps: set.actualReps,
          actualRpe: set.actualRpe,
          durationSeconds: set.durationSeconds,
          distanceM: set.distanceM,
        });
        if (issue) {
          throw new WorkoutValidationError(`${snapshot.name} set ${setIndex + 1}: ${issue}`);
        }
      });

      return { input: exercise, snapshot };
    });
  } catch (error) {
    if (error instanceof WorkoutValidationError) {
      return { ok: false, code: "validation", error: error.message };
    }
    throw error;
  }

  const outcome = await db.transaction(async (tx) => {
    const tdb = tx as unknown as AppDb;
    const [row] = await tdb
      .select({
        status: workouts.status,
        version: workouts.version,
        lastMutationId: workouts.lastMutationId,
      })
      .from(workouts)
      .where(and(eq(workouts.id, workoutId), eq(workouts.userId, userId)))
      .limit(1);
    if (!row) return { kind: "not_found" as const };
    if (row.status !== expectedStatus) {
      return { kind: mode === "active" ? ("not_active" as const) : ("not_editable" as const) };
    }
    if (row.lastMutationId === input.mutationId) {
      // Idempotent retry of a request that already succeeded.
      return { kind: "ok" as const };
    }
    if (row.version !== input.version) return { kind: "conflict" as const };

    const now = new Date();
    const updated = await tdb
      .update(workouts)
      .set({
        title: input.title,
        version: sql`${workouts.version} + 1`,
        lastMutationId: input.mutationId,
        updatedAt: now,
      })
      .where(
        and(
          eq(workouts.id, workoutId),
          eq(workouts.userId, userId),
          eq(workouts.status, expectedStatus),
          eq(workouts.version, input.version),
        ),
      )
      .returning({ version: workouts.version });
    if (updated.length === 0) return { kind: "conflict" as const };

    await tdb.delete(workoutExercises).where(eq(workoutExercises.workoutId, workoutId));

    for (const [position, item] of resolved.entries()) {
      await tdb.insert(workoutExercises).values({
        id: item.input.id,
        workoutId,
        exerciseId: item.input.exerciseId,
        loggedPosition: position,
        snapshot: item.snapshot,
        restSeconds: item.input.restSeconds,
        notes: item.input.notes,
      });
      for (const [setIndex, set] of item.input.sets.entries()) {
        await tdb.insert(workoutSets).values({
          id: set.id,
          workoutExerciseId: item.input.id,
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
          completedAt: set.completedAt ? new Date(set.completedAt) : null,
          note: set.note,
        });
      }
    }

    return { kind: "ok" as const };
  });

  if (outcome.kind === "ok") {
    const workout = await getWorkoutDetail(db, userId, workoutId);
    if (!workout) return { ok: false, code: "not_found", error: "Workout not found." };
    return { ok: true, workout };
  }
  if (outcome.kind === "not_found") {
    return { ok: false, code: "not_found", error: "Workout not found." };
  }
  if (outcome.kind === "not_editable") {
    return {
      ok: false,
      code: "validation",
      error: "Only completed workouts can be edited here.",
    };
  }
  const workout = await getWorkoutDetail(db, userId, workoutId);
  if (!workout) return { ok: false, code: "not_found", error: "Workout not found." };
  if (outcome.kind === "not_active") {
    return {
      ok: false,
      code: "not_active",
      error: "This workout is no longer active.",
      workout,
    };
  }
  return {
    ok: false,
    code: "conflict",
    error: "This workout was updated in another session. Reload the latest saved version.",
    workout,
  };
}

/** Autosave endpoint semantics: only active workouts accept draft sync. */
export async function syncWorkout(
  db: AppDb,
  userId: string,
  workoutId: string,
  rawInput: unknown,
): Promise<WorkoutMutationResult> {
  return saveWorkoutState(db, userId, workoutId, rawInput, "active");
}

/** Deliberate edits to a finished workout; derived analytics recompute from saved rows. */
export async function editCompletedWorkout(
  db: AppDb,
  userId: string,
  workoutId: string,
  rawInput: unknown,
): Promise<WorkoutMutationResult> {
  return saveWorkoutState(db, userId, workoutId, rawInput, "completed");
}

/** Permanently deletes an owned workout, its exercises/sets and any attached check-in. */
export async function deleteWorkout(
  db: AppDb,
  userId: string,
  workoutId: string,
): Promise<boolean> {
  if (!isUuid(workoutId)) return false;
  return db.transaction(async (tx) => {
    const tdb = tx as unknown as AppDb;
    const [owned] = await tdb
      .select({ id: workouts.id, sourceIntegrationId: workouts.sourceIntegrationId })
      .from(workouts)
      .where(and(eq(workouts.id, workoutId), eq(workouts.userId, userId)))
      .limit(1);
    if (!owned || owned.sourceIntegrationId) return false;
    await tdb
      .delete(checkIns)
      .where(and(eq(checkIns.userId, userId), eq(checkIns.workoutId, workoutId)));
    const deleted = await tdb
      .delete(workouts)
      .where(and(eq(workouts.id, workoutId), eq(workouts.userId, userId)))
      .returning({ id: workouts.id });
    return deleted.length > 0;
  });
}

export type { WorkoutExerciseInput, WorkoutSetInput };
