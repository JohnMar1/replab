import { asc, eq, inArray } from "drizzle-orm";
import type { AppDb } from "../db";
import {
  checkIns,
  consents,
  exercises,
  experimentObservations,
  experiments,
  experimentVersions,
  routineExercises,
  routines,
  routineSets,
  users,
  workoutExercises,
  workouts,
  workoutSets,
} from "../db/schema";
import {
  getOptionalContextConsent,
  type ConsentStatus,
} from "../context/consent";
import {
  EXPORT_APP,
  EXPORT_SCHEMA_VERSION,
  type ExportBundle,
  type ExportCheckIn,
  type ExportConsent,
  type ExportExperiment,
  type ExportExperimentObservation,
  type ExportExperimentVersion,
  type ExportRoutine,
  type ExportRoutineExercise,
  type ExportRoutineSet,
  type ExportUser,
  type ExportWorkout,
  type ExportWorkoutExercise,
  type ExportWorkoutSet,
} from "./export";

function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

export interface PrivacyOverview {
  checkInCount: number;
  workoutCount: number;
  routineCount: number;
  experimentCount: number;
  optionalContext: ConsentStatus;
}

export async function getPrivacyOverview(
  db: AppDb,
  userId: string,
): Promise<PrivacyOverview> {
  const [checkInRows, workoutRows, routineRows, experimentRows, optionalContext] =
    await Promise.all([
      db.select({ id: checkIns.id }).from(checkIns).where(eq(checkIns.userId, userId)),
      db.select({ id: workouts.id }).from(workouts).where(eq(workouts.userId, userId)),
      db.select({ id: routines.id }).from(routines).where(eq(routines.userId, userId)),
      db.select({ id: experiments.id }).from(experiments).where(eq(experiments.userId, userId)),
      getOptionalContextConsent(db, userId),
    ]);
  return {
    checkInCount: checkInRows.length,
    workoutCount: workoutRows.length,
    routineCount: routineRows.length,
    experimentCount: experimentRows.length,
    optionalContext,
  };
}

/**
 * Loads a complete, user-scoped export. Authentication tables are intentionally
 * excluded: passwords, tokens and session metadata are never part of a data
 * export. Synthetic sample data lives outside the database and is not included.
 */
export async function loadExportBundle(
  db: AppDb,
  userId: string,
  now = new Date(),
): Promise<ExportBundle | null> {
  const [userRow] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!userRow) return null;

  const [routineRows, workoutRows, checkInRows, experimentRows, consentRows] =
    await Promise.all([
      db.select().from(routines).where(eq(routines.userId, userId)).orderBy(asc(routines.createdAt)),
      db.select().from(workouts).where(eq(workouts.userId, userId)).orderBy(asc(workouts.startAt)),
      db.select().from(checkIns).where(eq(checkIns.userId, userId)).orderBy(asc(checkIns.capturedAt)),
      db
        .select()
        .from(experiments)
        .where(eq(experiments.userId, userId))
        .orderBy(asc(experiments.createdAt)),
      db.select().from(consents).where(eq(consents.userId, userId)).orderBy(asc(consents.grantedAt)),
    ]);

  const routineIds = routineRows.map((row) => row.id);
  const workoutIds = workoutRows.map((row) => row.id);
  const experimentIds = experimentRows.map((row) => row.id);

  const [routineExerciseRows, workoutExerciseRows, versionRows, observationRows] =
    await Promise.all([
      routineIds.length
        ? db
            .select()
            .from(routineExercises)
            .where(inArray(routineExercises.routineId, routineIds))
            .orderBy(asc(routineExercises.position))
        : [],
      workoutIds.length
        ? db
            .select()
            .from(workoutExercises)
            .where(inArray(workoutExercises.workoutId, workoutIds))
            .orderBy(asc(workoutExercises.loggedPosition))
        : [],
      experimentIds.length
        ? db
            .select()
            .from(experimentVersions)
            .where(inArray(experimentVersions.experimentId, experimentIds))
            .orderBy(asc(experimentVersions.version))
        : [],
      experimentIds.length
        ? db
            .select()
            .from(experimentObservations)
            .where(inArray(experimentObservations.experimentId, experimentIds))
            .orderBy(asc(experimentObservations.createdAt))
        : [],
    ]);

  const routineExerciseIds = routineExerciseRows.map((row) => row.id);
  const routineExerciseCatalogIds = Array.from(
    new Set(routineExerciseRows.map((row) => row.exerciseId)),
  );
  const workoutExerciseIds = workoutExerciseRows.map((row) => row.id);
  const [routineSetRows, workoutSetRows, routineCatalogRows] = await Promise.all([
    routineExerciseIds.length
      ? db
          .select()
          .from(routineSets)
          .where(inArray(routineSets.routineExerciseId, routineExerciseIds))
          .orderBy(asc(routineSets.setIndex))
      : [],
    workoutExerciseIds.length
      ? db
          .select()
          .from(workoutSets)
          .where(inArray(workoutSets.workoutExerciseId, workoutExerciseIds))
          .orderBy(asc(workoutSets.setIndex))
      : [],
    routineExerciseCatalogIds.length
      ? db.select().from(exercises).where(inArray(exercises.id, routineExerciseCatalogIds))
      : [],
  ]);
  const exerciseById = new Map(routineCatalogRows.map((row) => [row.id, row]));

  const routineSetsByExercise = new Map<string, ExportRoutineSet[]>();
  for (const set of routineSetRows) {
    const list = routineSetsByExercise.get(set.routineExerciseId) ?? [];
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
    });
    routineSetsByExercise.set(set.routineExerciseId, list);
  }

  const routineExercisesByRoutine = new Map<string, ExportRoutineExercise[]>();
  for (const exercise of routineExerciseRows) {
    const list = routineExercisesByRoutine.get(exercise.routineId) ?? [];
    const catalog = exerciseById.get(exercise.exerciseId);
    list.push({
      id: exercise.id,
      exerciseId: exercise.exerciseId,
      exerciseName: catalog?.name ?? "Unknown exercise",
      exerciseMetric: catalog?.metric ?? "load",
      loadConvention: catalog?.convention ?? null,
      exerciseEquipment: catalog?.equipment ?? "",
      position: exercise.position,
      restSeconds: exercise.restSeconds,
      notes: exercise.notes,
      sets: routineSetsByExercise.get(exercise.id) ?? [],
    });
    routineExercisesByRoutine.set(exercise.routineId, list);
  }

  const routineExport: ExportRoutine[] = routineRows.map((routine) => ({
    id: routine.id,
    title: routine.title,
    description: routine.description,
    folder: routine.folder,
    archivedAt: iso(routine.archivedAt),
    createdAt: routine.createdAt.toISOString(),
    updatedAt: routine.updatedAt.toISOString(),
    exercises: routineExercisesByRoutine.get(routine.id) ?? [],
  }));

  const workoutSetsByExercise = new Map<string, ExportWorkoutSet[]>();
  for (const set of workoutSetRows) {
    const list = workoutSetsByExercise.get(set.workoutExerciseId) ?? [];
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
      completedAt: iso(set.completedAt),
      note: set.note,
      createdAt: set.createdAt.toISOString(),
    });
    workoutSetsByExercise.set(set.workoutExerciseId, list);
  }

  const workoutExercisesByWorkout = new Map<string, ExportWorkoutExercise[]>();
  for (const exercise of workoutExerciseRows) {
    const list = workoutExercisesByWorkout.get(exercise.workoutId) ?? [];
    list.push({
      id: exercise.id,
      exerciseId: exercise.exerciseId,
      loggedPosition: exercise.loggedPosition,
      snapshot: exercise.snapshot,
      restSeconds: exercise.restSeconds,
      notes: exercise.notes,
      sets: workoutSetsByExercise.get(exercise.id) ?? [],
    });
    workoutExercisesByWorkout.set(exercise.workoutId, list);
  }

  const workoutExport: ExportWorkout[] = workoutRows.map((workout) => ({
    id: workout.id,
    title: workout.title,
    status: workout.status,
    sourceRoutineId: workout.sourceRoutineId,
    planSnapshot: workout.planSnapshot ?? null,
    startAt: workout.startAt.toISOString(),
    endAt: iso(workout.endAt),
    timezone: workout.timezone,
    version: workout.version,
    createdAt: workout.createdAt.toISOString(),
    updatedAt: workout.updatedAt.toISOString(),
    exercises: workoutExercisesByWorkout.get(workout.id) ?? [],
  }));

  const checkInExport: ExportCheckIn[] = checkInRows.map((checkIn) => ({
    id: checkIn.id,
    workoutId: checkIn.workoutId,
    capturedAt: checkIn.capturedAt.toISOString(),
    retrospective: checkIn.retrospective,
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
    createdAt: checkIn.createdAt.toISOString(),
    updatedAt: checkIn.updatedAt.toISOString(),
  }));

  const versionsByExperiment = new Map<string, ExportExperimentVersion[]>();
  for (const version of versionRows) {
    const list = versionsByExperiment.get(version.experimentId) ?? [];
    list.push({
      id: version.id,
      version: version.version,
      criteria: version.criteria,
      createdAt: version.createdAt.toISOString(),
    });
    versionsByExperiment.set(version.experimentId, list);
  }

  const observationsByExperiment = new Map<string, ExportExperimentObservation[]>();
  for (const observation of observationRows) {
    const list = observationsByExperiment.get(observation.experimentId) ?? [];
    list.push({
      id: observation.id,
      workoutId: observation.workoutId,
      criteriaVersion: observation.criteriaVersion,
      included: observation.included,
      reason: observation.reason,
      createdAt: observation.createdAt.toISOString(),
    });
    observationsByExperiment.set(observation.experimentId, list);
  }

  const experimentExport: ExportExperiment[] = experimentRows.map((experiment) => ({
    id: experiment.id,
    title: experiment.title,
    question: experiment.question,
    factor: experiment.factor,
    categories: experiment.categories,
    exerciseId: experiment.exerciseId,
    outcome: experiment.outcome,
    filters: experiment.filters,
    targetN: experiment.targetN,
    dateRangeStart: iso(experiment.dateRangeStart),
    dateRangeEnd: iso(experiment.dateRangeEnd),
    registrationVersion: experiment.registrationVersion,
    registeredAt: experiment.registeredAt.toISOString(),
    status: experiment.status,
    archivedAt: iso(experiment.archivedAt),
    createdAt: experiment.createdAt.toISOString(),
    updatedAt: experiment.updatedAt.toISOString(),
    versions: versionsByExperiment.get(experiment.id) ?? [],
    observations: observationsByExperiment.get(experiment.id) ?? [],
  }));

  const consentExport: ExportConsent[] = consentRows.map((consent) => ({
    id: consent.id,
    purpose: consent.purpose,
    version: consent.version,
    grantedAt: iso(consent.grantedAt),
    withdrawnAt: iso(consent.withdrawnAt),
  }));

  const user: ExportUser = {
    id: userRow.id,
    name: userRow.name,
    email: userRow.email,
    timezone: userRow.timezone,
    units: userRow.units,
    weeklySessionGoal: userRow.weeklySessionGoal,
    createdAt: userRow.createdAt.toISOString(),
    updatedAt: userRow.updatedAt.toISOString(),
  };

  return {
    app: EXPORT_APP,
    schemaVersion: EXPORT_SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    user,
    counts: {
      routines: routineExport.length,
      workouts: workoutExport.length,
      checkIns: checkInExport.length,
      experiments: experimentExport.length,
      consents: consentExport.length,
    },
    routines: routineExport,
    workouts: workoutExport,
    checkIns: checkInExport,
    experiments: experimentExport,
    consents: consentExport,
  };
}

/** Deletes every check-in for this user while leaving workouts intact. */
export async function deleteAllCheckIns(db: AppDb, userId: string): Promise<number> {
  const rows = await db
    .delete(checkIns)
    .where(eq(checkIns.userId, userId))
    .returning({ id: checkIns.id });
  return rows.length;
}

/**
 * Deletes the user row. All application tables reference `users.id` with
 * ON DELETE CASCADE, so routines, workouts, sets, check-ins, experiments,
 * observations and consents are removed in the same statement. Sessions and
 * credential accounts are also cascaded by Better Auth's schema.
 */
export async function deleteAccount(db: AppDb, userId: string): Promise<boolean> {
  const rows = await db.delete(users).where(eq(users.id, userId)).returning({ id: users.id });
  return rows.length > 0;
}
