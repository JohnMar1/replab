import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { AppDb } from "../db";
import { exercises, routineExercises, routineSets, routines } from "../db/schema";
import { toExerciseDTO, type ExerciseDTO } from "../exercises/repository";
import type { ExerciseSnapshot, SetType } from "../types";

export class RoutineValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RoutineValidationError";
  }
}

export interface RoutineSetTargets {
  setType: SetType;
  targetRepsMin: number | null;
  targetRepsMax: number | null;
  targetLoadKg: number | null;
  targetRpe: number | null;
  targetDurationSeconds: number | null;
  targetDistanceM: number | null;
}

export interface RoutineExerciseWrite {
  exerciseId: string;
  restSeconds: number | null;
  notes?: string | null;
  targets: RoutineSetTargets[];
}

export interface RoutineWriteInput {
  title: string;
  description: string | null;
  folder: string | null;
  exercises: RoutineExerciseWrite[];
}

export interface RoutineSetDetail extends RoutineSetTargets {
  id: string;
  setIndex: number;
}

export interface RoutineExerciseDetail {
  id: string;
  routineId: string;
  exerciseId: string;
  position: number;
  restSeconds: number | null;
  notes: string | null;
  exercise: ExerciseDTO;
  snapshot: ExerciseSnapshot;
  sets: RoutineSetDetail[];
}

export interface RoutineDetail {
  id: string;
  title: string;
  description: string | null;
  folder: string | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  sourceIntegrationId: string | null;
  exercises: RoutineExerciseDetail[];
}

export interface RoutineSummaryExercise {
  exerciseId: string;
  name: string;
  sets: number;
  minReps: number | null;
  maxReps: number | null;
}

export interface RoutineSummary {
  id: string;
  title: string;
  description: string | null;
  folder: string | null;
  archivedAt: Date | null;
  updatedAt: Date;
  sourceIntegrationId: string | null;
  exerciseCount: number;
  totalSets: number;
  exercises: RoutineSummaryExercise[];
}

async function assertExercisesAccessible(db: AppDb, userId: string, exerciseIds: string[]) {
  const unique = [...new Set(exerciseIds)];
  if (unique.length === 0) return;
  const rows = await db
    .select({ id: exercises.id, ownerId: exercises.ownerId, archivedAt: exercises.archivedAt })
    .from(exercises)
    .where(inArray(exercises.id, unique));

  const allowed = new Set(
    rows
      .filter((row) => (row.ownerId === null || row.ownerId === userId) && row.archivedAt === null)
      .map((row) => row.id),
  );
  for (const id of unique) {
    if (!allowed.has(id)) {
      throw new RoutineValidationError("One of the selected exercises is unavailable. Refresh and try again.");
    }
  }
}

async function insertRoutineExercises(
  db: AppDb,
  routineId: string,
  list: RoutineExerciseWrite[],
): Promise<void> {
  for (const [position, item] of list.entries()) {
    const routineExerciseId = randomUUID();
    await db.insert(routineExercises).values({
      id: routineExerciseId,
      routineId,
      exerciseId: item.exerciseId,
      position,
      restSeconds: item.restSeconds,
      notes: item.notes ?? null,
    });
    for (const [setIndex, target] of item.targets.entries()) {
      await db.insert(routineSets).values({
        id: randomUUID(),
        routineExerciseId,
        setIndex,
        setType: target.setType,
        targetRepsMin: target.targetRepsMin,
        targetRepsMax: target.targetRepsMax,
        targetLoadKg: target.targetLoadKg,
        targetRpe: target.targetRpe,
        targetDurationSeconds: target.targetDurationSeconds,
        targetDistanceM: target.targetDistanceM,
      });
    }
  }
}

export async function createRoutine(
  db: AppDb,
  userId: string,
  input: RoutineWriteInput,
): Promise<string> {
  if (input.exercises.length === 0) throw new RoutineValidationError("Add at least one exercise.");
  await assertExercisesAccessible(db, userId, input.exercises.map((item) => item.exerciseId));

  const routineId = randomUUID();
  await db.transaction(async (tx) => {
    const tdb = tx as unknown as AppDb;
    await tdb.insert(routines).values({
      id: routineId,
      userId,
      title: input.title,
      description: input.description,
      folder: input.folder,
    });
    await insertRoutineExercises(tdb, routineId, input.exercises);
  });
  return routineId;
}

/** Replaces the plan of a routine owned by the user. Returns false if not found/owned/archived. */
export async function updateRoutine(
  db: AppDb,
  userId: string,
  routineId: string,
  input: RoutineWriteInput,
): Promise<boolean> {
  if (input.exercises.length === 0) throw new RoutineValidationError("Add at least one exercise.");
  await assertExercisesAccessible(db, userId, input.exercises.map((item) => item.exerciseId));

  return db.transaction(async (tx) => {
    const tdb = tx as unknown as AppDb;
    const updated = await tdb
      .update(routines)
      .set({
        title: input.title,
        description: input.description,
        folder: input.folder,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(routines.id, routineId),
          eq(routines.userId, userId),
          isNull(routines.archivedAt),
          isNull(routines.sourceIntegrationId),
        ),
      )
      .returning({ id: routines.id });
    if (updated.length === 0) return false;

    await tdb.delete(routineExercises).where(eq(routineExercises.routineId, routineId));
    await insertRoutineExercises(tdb, routineId, input.exercises);
    return true;
  });
}

export async function getRoutineDetail(
  db: AppDb,
  userId: string,
  routineId: string,
): Promise<RoutineDetail | null> {
  const [routine] = await db
    .select()
    .from(routines)
    .where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
    .limit(1);
  if (!routine) return null;

  const planRows = await db
    .select({ re: routineExercises, ex: exercises })
    .from(routineExercises)
    .innerJoin(exercises, eq(routineExercises.exerciseId, exercises.id))
    .where(eq(routineExercises.routineId, routineId))
    .orderBy(asc(routineExercises.position));

  const exerciseRowIds = planRows.map((row) => row.re.id);
  const setRows = exerciseRowIds.length
    ? await db
        .select()
        .from(routineSets)
        .where(inArray(routineSets.routineExerciseId, exerciseRowIds))
        .orderBy(asc(routineSets.setIndex))
    : [];

  const setsByExercise = new Map<string, RoutineSetDetail[]>();
  for (const row of setRows) {
    const list = setsByExercise.get(row.routineExerciseId) ?? [];
    list.push({
      id: row.id,
      setIndex: row.setIndex,
      setType: row.setType,
      targetRepsMin: row.targetRepsMin,
      targetRepsMax: row.targetRepsMax,
      targetLoadKg: row.targetLoadKg,
      targetRpe: row.targetRpe,
      targetDurationSeconds: row.targetDurationSeconds,
      targetDistanceM: row.targetDistanceM,
    });
    setsByExercise.set(row.routineExerciseId, list);
  }

  return {
    id: routine.id,
    title: routine.title,
    description: routine.description,
    folder: routine.folder,
    archivedAt: routine.archivedAt,
    createdAt: routine.createdAt,
    updatedAt: routine.updatedAt,
    sourceIntegrationId: routine.sourceIntegrationId,
    exercises: planRows.map(({ re, ex }) => ({
      id: re.id,
      routineId: re.routineId,
      exerciseId: re.exerciseId,
      position: re.position,
      restSeconds: re.restSeconds,
      notes: re.notes,
      exercise: toExerciseDTO(ex),
      snapshot: {
        name: ex.name,
        equipment: ex.equipment,
        metric: ex.metric,
        convention: ex.convention,
      },
      sets: setsByExercise.get(re.id) ?? [],
    })),
  };
}

export async function listRoutines(
  db: AppDb,
  userId: string,
  options: { archived?: boolean } = {},
): Promise<RoutineSummary[]> {
  const rows = await db
    .select()
    .from(routines)
    .where(
      and(
        eq(routines.userId, userId),
        options.archived ? isNotNull(routines.archivedAt) : isNull(routines.archivedAt),
      ),
    );
  if (rows.length === 0) return [];
  rows.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

  const routineIds = rows.map((row) => row.id);
  const planRows = await db
    .select({ re: routineExercises, ex: exercises })
    .from(routineExercises)
    .innerJoin(exercises, eq(routineExercises.exerciseId, exercises.id))
    .where(inArray(routineExercises.routineId, routineIds))
    .orderBy(asc(routineExercises.position));

  const planExerciseIds = planRows.map((row) => row.re.id);
  const setRows = planExerciseIds.length
    ? await db
        .select()
        .from(routineSets)
        .where(inArray(routineSets.routineExerciseId, planExerciseIds))
        .orderBy(asc(routineSets.setIndex))
    : [];

  const setsByPlanExercise = new Map<string, typeof setRows>();
  for (const set of setRows) {
    const list = setsByPlanExercise.get(set.routineExerciseId) ?? [];
    list.push(set);
    setsByPlanExercise.set(set.routineExerciseId, list);
  }

  const byRoutine = new Map<string, RoutineSummaryExercise[]>();
  for (const { re, ex } of planRows) {
    const sets = setsByPlanExercise.get(re.id) ?? [];
    const repsMin = sets.map((set) => set.targetRepsMin).filter((value): value is number => value !== null);
    const repsMax = sets.map((set) => set.targetRepsMax).filter((value): value is number => value !== null);
    const list = byRoutine.get(re.routineId) ?? [];
    list.push({
      exerciseId: re.exerciseId,
      name: ex.name,
      sets: sets.length,
      minReps: repsMin.length ? Math.min(...repsMin) : null,
      maxReps: repsMax.length ? Math.max(...repsMax) : null,
    });
    byRoutine.set(re.routineId, list);
  }

  return rows.map((routine) => {
    const list = byRoutine.get(routine.id) ?? [];
    return {
      id: routine.id,
      title: routine.title,
      description: routine.description,
      folder: routine.folder,
      archivedAt: routine.archivedAt,
      updatedAt: routine.updatedAt,
      sourceIntegrationId: routine.sourceIntegrationId,
      exerciseCount: list.length,
      totalSets: list.reduce((sum, item) => sum + item.sets, 0),
      exercises: list,
    };
  });
}

/** Duplicates a routine owned by the user. Returns the new id, or null if not found/owned. */
export async function duplicateRoutine(
  db: AppDb,
  userId: string,
  routineId: string,
): Promise<string | null> {
  const detail = await getRoutineDetail(db, userId, routineId);
  if (!detail || detail.archivedAt) return null;
  const title = `${detail.title} (copy)`.slice(0, 80);
  return createRoutine(db, userId, {
    title,
    description: detail.description,
    folder: detail.folder,
    exercises: detail.exercises.map((item) => ({
      exerciseId: item.exerciseId,
      restSeconds: item.restSeconds,
      notes: item.notes,
      targets: item.sets.map((set) => ({
        setType: set.setType,
        targetRepsMin: set.targetRepsMin,
        targetRepsMax: set.targetRepsMax,
        targetLoadKg: set.targetLoadKg,
        targetRpe: set.targetRpe,
        targetDurationSeconds: set.targetDurationSeconds,
        targetDistanceM: set.targetDistanceM,
      })),
    })),
  });
}

/** Archives or restores a routine owned by the user. Returns false when not owned/found. */
export async function setRoutineArchived(
  db: AppDb,
  userId: string,
  routineId: string,
  archived: boolean,
): Promise<boolean> {
  const updated = await db
    .update(routines)
    .set({ archivedAt: archived ? new Date() : null, updatedAt: new Date() })
    .where(
      and(
        eq(routines.id, routineId),
        eq(routines.userId, userId),
        isNull(routines.sourceIntegrationId),
      ),
    )
    .returning({ id: routines.id });
  return updated.length > 0;
}
