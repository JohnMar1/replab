import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from "drizzle-orm";
import type { AppDb } from "@/lib/db";
import {
  exercises,
  hevyBodyMeasurements,
  hevyConnections,
  hevyResources,
  routineExercises,
  routineSets,
  routines,
  users,
  workoutExercises,
  workoutSets,
  workouts,
} from "@/lib/db/schema";
import type { ExerciseMetric, ExerciseSnapshot, SetType } from "@/lib/types";
import { HevyApiError, getHevyPage, getHevyWorkoutEvents } from "./client";
import { hevyOAuthConfig, openHevyCredentials, sealHevyCredentials } from "./credentials";
import type {
  HevyBodyMeasurement,
  HevyCredentials,
  HevyExerciseTemplate,
  HevyResourceType,
  HevyRoutine,
  HevyRoutineFolder,
  HevySyncPhase,
  HevyWorkout,
  HevyWorkoutEvent,
} from "./types";

const RESOURCE_TYPES: HevyResourceType[] = [
  "exercise_template",
  "routine_folder",
  "routine",
  "workout",
  "body_measurement",
];

export interface HevyConnectionSummary {
  id: string;
  authType: "api_key" | "oauth";
  username: string | null;
  status: "connected" | "syncing" | "error";
  syncPhase: HevySyncPhase;
  syncPage: number;
  syncMode: "initial" | "incremental" | null;
  syncStartedAt: Date | null;
  lastSyncAt: Date | null;
  retryAfterAt: Date | null;
  lastSyncError: string | null;
  counts: Record<HevyResourceType, number>;
}

export interface HevySyncStepResult {
  complete: boolean;
  busy: boolean;
  phase: HevySyncPhase;
  page: number;
  pageCount: number | null;
  counts: Record<HevyResourceType, number>;
  retryAfterAt: Date | null;
}

function stableId(kind: string, connectionId: string, externalId: string): string {
  const hash = createHash("sha256")
    .update(`replab:hevy:${kind}:${connectionId}:${externalId}`)
    .digest("hex")
    .slice(0, 32)
    .split("");
  hash[12] = "5";
  hash[16] = ((Number.parseInt(hash[16]!, 16) & 0x3) | 0x8).toString(16);
  const hex = hash.join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function resourceExternalId(type: HevyResourceType, item: unknown): string {
  const row = object(item);
  if (!row) throw new Error("Hevy returned an invalid resource.");
  if (type === "body_measurement") {
    if (typeof row.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) {
      throw new Error("Hevy returned a body measurement without a valid date.");
    }
    return row.date;
  }
  const id = row.id;
  if (typeof id !== "string" && typeof id !== "number") {
    throw new Error("Hevy returned a resource without an ID.");
  }
  return String(id);
}

function resourceTypeForPhase(
  phase: Exclude<HevySyncPhase, "workout_events" | "complete">,
): HevyResourceType {
  switch (phase) {
    case "exercise_templates":
      return "exercise_template";
    case "routine_folders":
      return "routine_folder";
    case "routines":
      return "routine";
    case "workouts":
      return "workout";
    case "body_measurements":
      return "body_measurement";
  }
}

function sourceUpdatedAt(item: unknown): Date | null {
  const row = object(item);
  const value = row?.updated_at ?? row?.created_at;
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function normalizeName(value: string): string {
  return value.toLocaleLowerCase().trim().replace(/\s+/g, " ");
}

function displayEquipment(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function metricForTemplate(type: string | undefined): ExerciseMetric | null {
  switch (type?.toLowerCase()) {
    case "weight_reps":
      return "load";
    case "reps_only":
    case "reps":
      return "reps";
    case "bodyweight_reps":
      return "weighted_bodyweight";
    case "bodyweight_assisted_reps":
      return "assisted_bodyweight";
    case "duration":
    case "weight_duration":
      return "duration";
    case "distance_duration":
      return "distance_duration";
    case "short_distance_weight":
      return "distance_load";
    default:
      return null;
  }
}

function metricForWorkoutExercise(
  exercise: HevyWorkout["exercises"][number],
  template: HevyExerciseTemplate | null,
): ExerciseMetric {
  const mapped = metricForTemplate(template?.type);
  if (mapped) return mapped;
  const sets = exercise.sets ?? [];
  if (sets.some((set) => set.distance_meters != null && set.duration_seconds != null)) {
    return sets.some((set) => set.weight_kg != null) ? "distance_load" : "distance_duration";
  }
  if (sets.some((set) => set.duration_seconds != null)) return "duration";
  if (sets.some((set) => set.weight_kg != null && set.reps != null)) return "load";
  if (sets.some((set) => set.weight_kg != null)) return "weighted_bodyweight";
  return "reps";
}

function normalizeSetType(value: string | undefined): SetType {
  switch (value?.toLowerCase()) {
    case "warmup":
    case "warm_up":
      return "warmup";
    case "dropset":
    case "drop":
      return "drop";
    case "failure":
      return "failure";
    default:
      return "normal";
  }
}

function safeDate(value: string, fallback: Date): Date {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date;
}

function setsOf<T extends { items: unknown[] }>(page: T): unknown[] {
  return page.items;
}

async function connectionCounts(
  db: AppDb,
  connectionId: string,
): Promise<Record<HevyResourceType, number>> {
  const rows = await db
    .select({ resourceType: hevyResources.resourceType, total: sql<number>`count(*)::int` })
    .from(hevyResources)
    .where(and(eq(hevyResources.connectionId, connectionId), isNull(hevyResources.deletedAt)))
    .groupBy(hevyResources.resourceType);
  const counts = Object.fromEntries(RESOURCE_TYPES.map((type) => [type, 0])) as Record<
    HevyResourceType,
    number
  >;
  for (const row of rows) counts[row.resourceType] = Number(row.total);
  return counts;
}

export async function getHevyConnectionSummary(
  db: AppDb,
  userId: string,
): Promise<HevyConnectionSummary | null> {
  const [connection] = await db
    .select()
    .from(hevyConnections)
    .where(eq(hevyConnections.userId, userId))
    .limit(1);
  if (!connection) return null;
  return {
    id: connection.id,
    authType: connection.authType,
    username: connection.hevyUsername,
    status: connection.status,
    syncPhase: connection.syncPhase,
    syncPage: connection.syncPage,
    syncMode: connection.syncMode,
    syncStartedAt: connection.syncStartedAt,
    lastSyncAt: connection.lastSyncAt,
    retryAfterAt: connection.retryAfterAt,
    lastSyncError: connection.lastSyncError,
    counts: await connectionCounts(db, connection.id),
  };
}

async function saveResource(
  db: AppDb,
  input: {
    connectionId: string;
    type: HevyResourceType;
    externalId: string;
    localRecordId: string | null;
    payload: Record<string, unknown>;
    importedAt: Date;
    updatedAt: Date | null;
  },
): Promise<void> {
  await db
    .insert(hevyResources)
    .values({
      id: stableId("resource", input.connectionId, `${input.type}:${input.externalId}`),
      connectionId: input.connectionId,
      resourceType: input.type,
      externalId: input.externalId,
      localRecordId: input.localRecordId,
      sourceUpdatedAt: input.updatedAt,
      payload: input.payload,
      importedAt: input.importedAt,
      deletedAt: null,
    })
    .onConflictDoUpdate({
      target: [hevyResources.connectionId, hevyResources.resourceType, hevyResources.externalId],
      set: {
        localRecordId: input.localRecordId,
        sourceUpdatedAt: input.updatedAt,
        payload: input.payload,
        importedAt: input.importedAt,
        deletedAt: null,
      },
    });
}

async function findTemplate(
  db: AppDb,
  connectionId: string,
  externalId: string | undefined,
): Promise<{ exerciseId: string | null; template: HevyExerciseTemplate | null }> {
  if (!externalId) return { exerciseId: null, template: null };
  const [resource] = await db
    .select({ localRecordId: hevyResources.localRecordId, payload: hevyResources.payload })
    .from(hevyResources)
    .where(
      and(
        eq(hevyResources.connectionId, connectionId),
        eq(hevyResources.resourceType, "exercise_template"),
        eq(hevyResources.externalId, externalId),
        isNull(hevyResources.deletedAt),
      ),
    )
    .limit(1);
  return {
    exerciseId: resource?.localRecordId ?? null,
    template: resource ? (resource.payload as unknown as HevyExerciseTemplate) : null,
  };
}

async function importExerciseTemplate(
  db: AppDb,
  userId: string,
  connectionId: string,
  template: HevyExerciseTemplate,
  importedAt: Date,
): Promise<void> {
  if (typeof template.id !== "string" || typeof template.title !== "string") {
    throw new Error("Hevy returned an invalid exercise template.");
  }
  const metric = metricForTemplate(template.type);
  if (!metric) {
    // Keep an unsupported template in the provider resource store. Workouts that use
    // it still receive a conservative metric snapshot based on their actual set fields.
    await saveResource(db, {
      connectionId,
      type: "exercise_template",
      externalId: template.id,
      localRecordId: null,
      payload: template as unknown as Record<string, unknown>,
      importedAt,
      updatedAt: null,
    });
    return;
  }

  const [existingResource] = await db
    .select({ localRecordId: hevyResources.localRecordId })
    .from(hevyResources)
    .where(
      and(
        eq(hevyResources.connectionId, connectionId),
        eq(hevyResources.resourceType, "exercise_template"),
        eq(hevyResources.externalId, template.id),
      ),
    )
    .limit(1);
  let localRecordId = existingResource?.localRecordId ?? null;
  if (localRecordId) {
    const [existing] = await db
      .select({ id: exercises.id })
      .from(exercises)
      .where(eq(exercises.id, localRecordId))
      .limit(1);
    if (!existing) localRecordId = null;
  }

  if (!localRecordId) {
    const accessible = await db
      .select()
      .from(exercises)
      .where(or(isNull(exercises.ownerId), eq(exercises.ownerId, userId)));
    const normalized = normalizeName(template.title);
    const matching = accessible.find(
      (exercise) =>
        normalizeName(exercise.name) === normalized &&
        exercise.metric === metric &&
        exercise.archivedAt === null,
    );
    if (matching) {
      localRecordId = matching.id;
    } else {
      localRecordId = stableId("exercise", connectionId, template.id);
      const equipment = displayEquipment(template.equipment);
      await db
        .insert(exercises)
        .values({
          id: localRecordId,
          ownerId: userId,
          slug: null,
          name: template.title,
          aliases: [],
          metric,
          // Hevy does not document a universal per-side/per-dumbbell convention.
          // Keep this unknown until the user classifies the movement locally.
          convention: null,
          equipment,
          primaryMuscles: template.primary_muscle_group ? [template.primary_muscle_group] : [],
          secondaryMuscles: template.secondary_muscle_groups ?? [],
          instructions: null,
          sourceIntegrationId: connectionId,
          sourceExternalId: template.id,
        })
        .onConflictDoNothing();
    }
  }
  await saveResource(db, {
    connectionId,
    type: "exercise_template",
    externalId: template.id,
    localRecordId,
    payload: template as unknown as Record<string, unknown>,
    importedAt,
    updatedAt: sourceUpdatedAt(template),
  });
}

async function importWorkout(
  db: AppDb,
  userId: string,
  connectionId: string,
  item: HevyWorkout,
  importedAt: Date,
  timezone: string,
): Promise<void> {
  if (
    typeof item.id !== "string" ||
    typeof item.title !== "string" ||
    typeof item.start_time !== "string" ||
    !Array.isArray(item.exercises)
  ) {
    throw new Error("Hevy returned an invalid workout.");
  }
  const startedAt = safeDate(item.start_time, importedAt);
  const endedAt = safeDate(item.end_time, startedAt);
  const workoutId = stableId("workout", connectionId, item.id);
  const potentialRoutineId = item.routine_id
    ? stableId("routine", connectionId, item.routine_id)
    : null;
  const [linkedRoutine] = potentialRoutineId
    ? await db
        .select({ id: routines.id })
        .from(routines)
        .where(
          and(
            eq(routines.id, potentialRoutineId),
            eq(routines.sourceIntegrationId, connectionId),
          ),
        )
        .limit(1)
    : [];
  const routineId = linkedRoutine?.id ?? null;
  await db
    .insert(workouts)
    .values({
      id: workoutId,
      userId,
      sourceRoutineId: routineId,
      title: item.title,
      planSnapshot: null,
      status: "completed",
      startAt: startedAt,
      endAt: endedAt,
      timezone,
      version: 1,
      sourceIntegrationId: connectionId,
      sourceExternalId: item.id,
      sourceUpdatedAt: sourceUpdatedAt(item),
      updatedAt: importedAt,
    })
    .onConflictDoUpdate({
      target: [workouts.sourceIntegrationId, workouts.sourceExternalId],
      targetWhere: sql`${workouts.sourceIntegrationId} is not null and ${workouts.sourceExternalId} is not null`,
      set: {
        title: item.title,
        sourceRoutineId: routineId,
        status: "completed",
        startAt: startedAt,
        endAt: endedAt,
        timezone,
        sourceUpdatedAt: sourceUpdatedAt(item),
        updatedAt: importedAt,
      },
    });

  await db.delete(workoutExercises).where(eq(workoutExercises.workoutId, workoutId));
  const templateEntries = await Promise.all(
    item.exercises.map(async (exercise) => ({
      exercise,
      templateRef: await findTemplate(db, connectionId, exercise.exercise_template_id),
    })),
  );
  for (const [position, { exercise, templateRef }] of templateEntries.entries()) {
    const snapshot: ExerciseSnapshot = {
      name: exercise.title,
      equipment: displayEquipment(templateRef.template?.equipment),
      metric: metricForWorkoutExercise(exercise, templateRef.template),
      convention: templateRef.exerciseId
        ? (
            await db
              .select({ convention: exercises.convention })
              .from(exercises)
              .where(eq(exercises.id, templateRef.exerciseId))
              .limit(1)
          )[0]?.convention ?? null
        : null,
    };
    const workoutExerciseId = stableId("workout-exercise", connectionId, `${item.id}:${position}`);
    await db.insert(workoutExercises).values({
      id: workoutExerciseId,
      workoutId,
      exerciseId: templateRef.exerciseId,
      loggedPosition: position,
      snapshot,
      restSeconds: exercise.rest_seconds ?? null,
      notes:
        exercise.pinned_notes?.map((note) => note.text ?? note.content ?? "").filter(Boolean).join("\n") ||
        exercise.notes ||
        null,
    });
    for (const [setIndex, set] of (exercise.sets ?? []).entries()) {
      await db.insert(workoutSets).values({
        id: stableId("workout-set", connectionId, `${item.id}:${position}:${setIndex}`),
        workoutExerciseId,
        setIndex,
        setType: normalizeSetType(set.type),
        actualLoadKg: set.weight_kg ?? null,
        actualReps: set.reps ?? null,
        actualRpe: set.rpe ?? null,
        durationSeconds: set.duration_seconds ?? null,
        distanceM: set.distance_meters ?? null,
        // The API exposes a workout end time, not per-set completion times. This
        // timestamp marks the imported set as complete for existing analytics only.
        completedAt: endedAt,
        note: set.custom_metric == null ? null : `Hevy custom metric: ${set.custom_metric}`,
      });
    }
  }
  await saveResource(db, {
    connectionId,
    type: "workout",
    externalId: item.id,
    localRecordId: workoutId,
    payload: item as unknown as Record<string, unknown>,
    importedAt,
    updatedAt: sourceUpdatedAt(item),
  });
}

async function folderTitle(
  db: AppDb,
  connectionId: string,
  folderId: number | null | undefined,
): Promise<string | null> {
  if (folderId == null) return null;
  const [folder] = await db
    .select({ payload: hevyResources.payload })
    .from(hevyResources)
    .where(
      and(
        eq(hevyResources.connectionId, connectionId),
        eq(hevyResources.resourceType, "routine_folder"),
        eq(hevyResources.externalId, String(folderId)),
        isNull(hevyResources.deletedAt),
      ),
    )
    .limit(1);
  const payload = object(folder?.payload);
  return typeof payload?.title === "string" ? payload.title : null;
}

async function importRoutine(
  db: AppDb,
  userId: string,
  connectionId: string,
  routine: HevyRoutine,
  importedAt: Date,
): Promise<void> {
  if (typeof routine.id !== "string" || typeof routine.title !== "string" || !Array.isArray(routine.exercises)) {
    throw new Error("Hevy returned an invalid routine.");
  }
  const routineId = stableId("routine", connectionId, routine.id);
  const folder = await folderTitle(db, connectionId, routine.folder_id);
  await db
    .insert(routines)
    .values({
      id: routineId,
      userId,
      title: routine.title,
      description: null,
      folder,
      sourceIntegrationId: connectionId,
      sourceExternalId: routine.id,
      updatedAt: importedAt,
    })
    .onConflictDoUpdate({
      target: [routines.sourceIntegrationId, routines.sourceExternalId],
      targetWhere: sql`${routines.sourceIntegrationId} is not null and ${routines.sourceExternalId} is not null`,
      set: { title: routine.title, folder, updatedAt: importedAt, archivedAt: null },
    });
  await db.delete(routineExercises).where(eq(routineExercises.routineId, routineId));
  for (const [position, exercise] of routine.exercises.entries()) {
    const template = await findTemplate(db, connectionId, exercise.exercise_template_id);
    if (!template.exerciseId) continue;
    const routineExerciseId = stableId("routine-exercise", connectionId, `${routine.id}:${position}`);
    await db.insert(routineExercises).values({
      id: routineExerciseId,
      routineId,
      exerciseId: template.exerciseId,
      position,
      restSeconds: exercise.rest_seconds ?? null,
      notes: exercise.notes ?? null,
    });
    for (const [setIndex, set] of (exercise.sets ?? []).entries()) {
      const min = set.rep_range?.start ?? set.reps ?? null;
      const max = set.rep_range?.end ?? set.reps ?? null;
      await db.insert(routineSets).values({
        id: stableId("routine-set", connectionId, `${routine.id}:${position}:${setIndex}`),
        routineExerciseId,
        setIndex,
        setType: normalizeSetType(set.type),
        targetRepsMin: min == null ? null : Math.floor(min),
        targetRepsMax: max == null ? null : Math.floor(max),
        targetLoadKg: set.weight_kg ?? null,
        targetRpe: null,
        targetDurationSeconds: set.duration_seconds ?? null,
        targetDistanceM: set.distance_meters ?? null,
      });
    }
  }
  await saveResource(db, {
    connectionId,
    type: "routine",
    externalId: routine.id,
    localRecordId: routineId,
    payload: routine as unknown as Record<string, unknown>,
    importedAt,
    updatedAt: sourceUpdatedAt(routine),
  });
}

async function importBodyMeasurement(
  db: AppDb,
  userId: string,
  connectionId: string,
  measurement: HevyBodyMeasurement,
  importedAt: Date,
): Promise<void> {
  const externalId = resourceExternalId("body_measurement", measurement);
  const id = stableId("body-measurement", connectionId, externalId);
  const values = Object.fromEntries(
    Object.entries(measurement).filter(([, value]) => value === null || typeof value === "string" || typeof value === "number"),
  ) as Record<string, number | string | null>;
  await db
    .insert(hevyBodyMeasurements)
    .values({
      id,
      userId,
      connectionId,
      externalId,
      date: measurement.date,
      measurements: values,
      sourceUpdatedAt: sourceUpdatedAt(measurement),
      updatedAt: importedAt,
    })
    .onConflictDoUpdate({
      target: [hevyBodyMeasurements.connectionId, hevyBodyMeasurements.externalId],
      set: { date: measurement.date, measurements: values, sourceUpdatedAt: sourceUpdatedAt(measurement), updatedAt: importedAt },
    });
  await saveResource(db, {
    connectionId,
    type: "body_measurement",
    externalId,
    localRecordId: id,
    payload: measurement as unknown as Record<string, unknown>,
    importedAt,
    updatedAt: sourceUpdatedAt(measurement),
  });
}

async function deleteImportedWorkout(
  db: AppDb,
  connectionId: string,
  externalId: string,
  deletedAt: Date,
): Promise<void> {
  await db
    .delete(workouts)
    .where(
      and(
        eq(workouts.sourceIntegrationId, connectionId),
        eq(workouts.sourceExternalId, externalId),
      ),
    );
  await db
    .update(hevyResources)
    .set({ deletedAt, importedAt: deletedAt })
    .where(
      and(
        eq(hevyResources.connectionId, connectionId),
        eq(hevyResources.resourceType, "workout"),
        eq(hevyResources.externalId, externalId),
      ),
    );
}

async function applyWorkoutEvent(
  db: AppDb,
  userId: string,
  connectionId: string,
  event: HevyWorkoutEvent,
  importedAt: Date,
  timezone: string,
): Promise<void> {
  if (event.type === "updated") {
    await importWorkout(db, userId, connectionId, event.workout, importedAt, timezone);
  } else if (event.type === "deleted" && typeof event.id === "string") {
    await deleteImportedWorkout(
      db,
      connectionId,
      event.id,
      safeDate(event.deleted_at ?? "", importedAt),
    );
  }
}

async function markMissingResources(
  db: AppDb,
  connectionId: string,
  resourceType: HevyResourceType,
  startedAt: Date,
): Promise<void> {
  const missing = await db
    .select({ externalId: hevyResources.externalId, localRecordId: hevyResources.localRecordId })
    .from(hevyResources)
    .where(
      and(
        eq(hevyResources.connectionId, connectionId),
        eq(hevyResources.resourceType, resourceType),
        lt(hevyResources.importedAt, startedAt),
        isNull(hevyResources.deletedAt),
      ),
    );
  for (const resource of missing) {
    if (resourceType === "workout") {
      await deleteImportedWorkout(db, connectionId, resource.externalId, startedAt);
    } else if (resourceType === "routine" && resource.localRecordId) {
      await db
        .delete(routines)
        .where(
          and(
            eq(routines.id, resource.localRecordId),
            eq(routines.sourceIntegrationId, connectionId),
          ),
        );
    } else if (resourceType === "exercise_template" && resource.localRecordId) {
      await db
        .update(exercises)
        .set({ archivedAt: startedAt, updatedAt: startedAt })
        .where(
          and(
            eq(exercises.id, resource.localRecordId),
            eq(exercises.sourceIntegrationId, connectionId),
          ),
        );
    } else if (resourceType === "body_measurement" && resource.localRecordId) {
      await db
        .delete(hevyBodyMeasurements)
        .where(
          and(
            eq(hevyBodyMeasurements.id, resource.localRecordId),
            eq(hevyBodyMeasurements.connectionId, connectionId),
          ),
        );
    }
    await db
      .update(hevyResources)
      .set({ deletedAt: startedAt })
      .where(
        and(
          eq(hevyResources.connectionId, connectionId),
          eq(hevyResources.resourceType, resourceType),
          eq(hevyResources.externalId, resource.externalId),
        ),
      );
  }
}

function nextPhase(phase: HevySyncPhase, mode: "initial" | "incremental"): HevySyncPhase {
  switch (phase) {
    case "exercise_templates":
      return "routine_folders";
    case "routine_folders":
      return "routines";
    case "routines":
      return "workouts";
    case "workouts":
      return mode === "incremental" ? "workout_events" : "body_measurements";
    case "workout_events":
      return "body_measurements";
    case "body_measurements":
      return "complete";
    case "complete":
      return "complete";
  }
}

async function refreshCredentialsIfNeeded(
  db: AppDb,
  connection: typeof hevyConnections.$inferSelect,
): Promise<HevyCredentials> {
  const credentials = openHevyCredentials(connection.encryptedCredentials);
  if (credentials.kind !== "oauth" || credentials.expiresAt > Date.now() + 90_000) {
    return credentials;
  }
  const config = hevyOAuthConfig();
  if (!config.enabled || !config.clientId || !config.clientSecret) {
    throw new Error("OAuth configuration is no longer enabled. Reconnect after approval and configuration.");
  }
  // Hevy refresh tokens are single-use. Persist the rotated pair before making any
  // subsequent API request; a failed DB write must not consume the new access token.
  const { refreshHevyToken } = await import("./client");
  const rotated = await refreshHevyToken(credentials, {
    clientId: config.clientId,
    clientSecret: config.clientSecret,
  });
  await db
    .update(hevyConnections)
    .set({
      encryptedCredentials: sealHevyCredentials(rotated),
      updatedAt: new Date(),
    })
    .where(eq(hevyConnections.id, connection.id));
  return rotated;
}

async function applyResourcePage(
  db: AppDb,
  input: {
    type: Exclude<HevySyncPhase, "workout_events" | "complete">;
    items: unknown[];
    userId: string;
    connectionId: string;
    importedAt: Date;
    timezone: string;
  },
): Promise<void> {
  for (const raw of input.items) {
    const payload = object(raw);
    const externalId = resourceExternalId(resourceTypeForPhase(input.type), raw);
    if (!payload) throw new Error("Hevy returned an invalid resource payload.");
    switch (input.type) {
      case "exercise_templates":
        await importExerciseTemplate(
          db,
          input.userId,
          input.connectionId,
          raw as HevyExerciseTemplate,
          input.importedAt,
        );
        break;
      case "routine_folders": {
        const folder = raw as HevyRoutineFolder;
        if (typeof folder.title !== "string") throw new Error("Hevy returned an invalid routine folder.");
        await saveResource(db, {
          connectionId: input.connectionId,
          type: "routine_folder",
          externalId,
          localRecordId: null,
          payload,
          importedAt: input.importedAt,
          updatedAt: sourceUpdatedAt(raw),
        });
        break;
      }
      case "routines":
        await importRoutine(
          db,
          input.userId,
          input.connectionId,
          raw as HevyRoutine,
          input.importedAt,
        );
        break;
      case "workouts":
        await importWorkout(
          db,
          input.userId,
          input.connectionId,
          raw as HevyWorkout,
          input.importedAt,
          input.timezone,
        );
        break;
      case "body_measurements":
        await importBodyMeasurement(
          db,
          input.userId,
          input.connectionId,
          raw as HevyBodyMeasurement,
          input.importedAt,
        );
        break;
    }
  }
}

export async function runHevySyncStep(
  db: AppDb,
  userId: string,
  timezone: string,
  now = new Date(),
): Promise<HevySyncStepResult> {
  let [connection] = await db
    .select()
    .from(hevyConnections)
    .where(eq(hevyConnections.userId, userId))
    .limit(1);
  if (!connection) throw new Error("Connect a Hevy account before syncing.");
  if (connection.retryAfterAt && connection.retryAfterAt > now) {
    return {
      complete: false,
      busy: false,
      phase: connection.syncPhase,
      page: connection.syncPage,
      pageCount: null,
      counts: await connectionCounts(db, connection.id),
      retryAfterAt: connection.retryAfterAt,
    };
  }
  const [leasedConnection] = await db
    .update(hevyConnections)
    .set({ syncLeaseUntil: new Date(now.getTime() + 5 * 60_000), updatedAt: now })
    .where(
      and(
        eq(hevyConnections.id, connection.id),
        or(isNull(hevyConnections.syncLeaseUntil), lt(hevyConnections.syncLeaseUntil, now)),
      ),
    )
    .returning();
  if (!leasedConnection) {
    return {
      complete: false,
      busy: true,
      phase: connection.syncPhase,
      page: connection.syncPage,
      pageCount: null,
      counts: await connectionCounts(db, connection.id),
      retryAfterAt: connection.syncLeaseUntil,
    };
  }
  connection = leasedConnection;
  let mode = connection.syncMode;
  if (!mode) {
    mode = connection.lastSyncAt ? "incremental" : "initial";
    connection = (
      await db
        .update(hevyConnections)
        .set({
          status: "syncing",
          syncMode: mode,
          syncPhase: "exercise_templates",
          syncPage: 1,
          syncStartedAt: now,
          retryAfterAt: null,
          lastSyncError: null,
          updatedAt: now,
        })
        .where(eq(hevyConnections.id, connection.id))
        .returning()
    )[0]!;
  } else if (connection.status !== "syncing") {
    connection = (
      await db
        .update(hevyConnections)
        .set({ status: "syncing", retryAfterAt: null, lastSyncError: null, updatedAt: now })
        .where(eq(hevyConnections.id, connection.id))
        .returning()
    )[0]!;
  }
  const credentials = await refreshCredentialsIfNeeded(db, connection);
  const startedAt = connection.syncStartedAt ?? now;
  const phase = connection.syncPhase;
  if (phase === "complete") {
    await db
      .update(hevyConnections)
      .set({
        status: "connected",
        syncMode: null,
        syncStartedAt: null,
        syncLeaseUntil: null,
        lastSyncAt: now,
        syncCursorAt: startedAt,
        retryAfterAt: null,
        lastSyncError: null,
        updatedAt: now,
      })
      .where(eq(hevyConnections.id, connection.id));
    return {
      complete: true,
      busy: false,
      phase,
      page: connection.syncPage,
      pageCount: 0,
      counts: await connectionCounts(db, connection.id),
      retryAfterAt: null,
    };
  }

  let pageCount: number;
  let items: unknown[];
  if (phase === "workout_events") {
    const events = await getHevyWorkoutEvents(
      connection.syncPage,
      connection.syncCursorAt ?? new Date(0),
      credentials,
    );
    pageCount = events.pageCount;
    items = events.items;
  } else {
    const endpoint = phase as Exclude<HevySyncPhase, "workout_events" | "complete">;
    const page = await getHevyPage(endpoint, connection.syncPage, credentials);
    pageCount = page.pageCount;
    items = setsOf(page);
  }

  await db.transaction(async (tx) => {
    const tdb = tx as unknown as AppDb;
    if (phase === "workout_events") {
      for (const event of items as HevyWorkoutEvent[]) {
        await applyWorkoutEvent(tdb, userId, connection.id, event, startedAt, timezone);
      }
    } else {
      await applyResourcePage(tdb, {
        type: phase as Exclude<HevySyncPhase, "workout_events" | "complete">,
        items,
        userId,
        connectionId: connection.id,
        importedAt: startedAt,
        timezone,
      });
      if (connection.syncPage >= pageCount || items.length === 0) {
        const resourceType =
          phase === "exercise_templates"
            ? "exercise_template"
            : phase === "routine_folders"
              ? "routine_folder"
              : phase === "routines"
                ? "routine"
                : phase === "workouts"
                  ? "workout"
                  : "body_measurement";
        await markMissingResources(tdb, connection.id, resourceType, startedAt);
      }
    }
    const finalPage = connection.syncPage >= pageCount || items.length === 0;
    const next = finalPage ? nextPhase(phase, mode!) : phase;
    const complete = next === "complete";
    await tdb
      .update(hevyConnections)
      .set({
        status: complete ? "connected" : "syncing",
        syncPhase: next,
        syncPage: finalPage ? 1 : connection.syncPage + 1,
        syncMode: complete ? null : mode,
        syncStartedAt: complete ? null : startedAt,
        syncCursorAt: complete ? startedAt : connection.syncCursorAt,
        syncRequestedAt: complete ? null : connection.syncRequestedAt,
        lastSyncAt: complete ? now : connection.lastSyncAt,
        retryAfterAt: null,
        lastSyncError: null,
        syncLeaseUntil: null,
        updatedAt: now,
      })
      .where(eq(hevyConnections.id, connection.id));
  });

  const [updated] = await db
    .select()
    .from(hevyConnections)
    .where(eq(hevyConnections.id, connection.id))
    .limit(1);
  const complete = updated?.syncMode === null && updated?.status === "connected";
  return {
    complete,
    busy: false,
    phase: updated?.syncPhase ?? phase,
    page: updated?.syncPage ?? 1,
    pageCount,
    counts: await connectionCounts(db, connection.id),
    retryAfterAt: updated?.retryAfterAt ?? null,
  };
}

export async function recordHevySyncError(
  db: AppDb,
  userId: string,
  error: unknown,
  now = new Date(),
): Promise<Date | null> {
  const [connection] = await db
    .select({ id: hevyConnections.id })
    .from(hevyConnections)
    .where(eq(hevyConnections.userId, userId))
    .limit(1);
  if (!connection) return null;
  const safeError = error instanceof HevyApiError
    ? error
    : new HevyApiError(null, "unavailable", "Sync stopped because an imported record could not be processed.");
  const retryAfterAt = safeError.retryAt;
  await db
    .update(hevyConnections)
    .set({
      status: "error",
      syncLeaseUntil: null,
      retryAfterAt,
      lastSyncError: safeError.message.slice(0, 240),
      updatedAt: now,
    })
    .where(eq(hevyConnections.id, connection.id));
  return retryAfterAt;
}

export async function requestHevySync(
  db: AppDb,
  userId: string,
  now = new Date(),
): Promise<boolean> {
  const updated = await db
    .update(hevyConnections)
    .set({ syncRequestedAt: now, updatedAt: now })
    .where(eq(hevyConnections.userId, userId))
    .returning({ id: hevyConnections.id });
  return updated.length > 0;
}

export async function requestHevySyncByProviderUser(
  db: AppDb,
  hevyUserId: string,
  now = new Date(),
): Promise<boolean> {
  const updated = await db
    .update(hevyConnections)
    .set({ syncRequestedAt: now, updatedAt: now })
    .where(
      and(
        eq(hevyConnections.hevyUserId, hevyUserId),
        eq(hevyConnections.authType, "oauth"),
      ),
    )
    .returning({ id: hevyConnections.id });
  return updated.length > 0;
}

export async function runDueHevySyncSteps(
  db: AppDb,
  now = new Date(),
  maxConnections = 20,
): Promise<{ processed: number; completed: number; errors: number }> {
  const periodicCutoff = new Date(now.getTime() - 6 * 60 * 60_000);
  const due = await db
    .select({ userId: hevyConnections.userId, timezone: users.timezone })
    .from(hevyConnections)
    .innerJoin(users, eq(users.id, hevyConnections.userId))
    .where(
      and(
        or(
          isNotNull(hevyConnections.syncRequestedAt),
          isNull(hevyConnections.lastSyncAt),
          lt(hevyConnections.lastSyncAt, periodicCutoff),
        ),
        or(isNull(hevyConnections.retryAfterAt), lt(hevyConnections.retryAfterAt, now)),
        or(isNull(hevyConnections.syncLeaseUntil), lt(hevyConnections.syncLeaseUntil, now)),
      ),
    )
    .orderBy(asc(hevyConnections.syncRequestedAt), asc(hevyConnections.lastSyncAt))
    .limit(Math.max(1, Math.min(100, maxConnections)));
  let processed = 0;
  let completed = 0;
  let errors = 0;
  for (const candidate of due) {
    try {
      for (let stepIndex = 0; stepIndex < 5; stepIndex += 1) {
        const step = await runHevySyncStep(db, candidate.userId, candidate.timezone, now);
        if (step.busy) break;
        processed += 1;
        if (step.complete) {
          completed += 1;
          break;
        }
      }
    } catch (error) {
      processed += 1;
      errors += 1;
      await recordHevySyncError(db, candidate.userId, error, now).catch(() => null);
    }
  }
  return { processed, completed, errors };
}

export async function deleteHevyConnection(
  db: AppDb,
  userId: string,
  deleteImportedData: boolean,
): Promise<boolean> {
  const [connection] = await db
    .select()
    .from(hevyConnections)
    .where(eq(hevyConnections.userId, userId))
    .limit(1);
  if (!connection) return false;
  if (deleteImportedData) {
    await db.transaction(async (tx) => {
      const tdb = tx as unknown as AppDb;
      await tdb
        .delete(workouts)
        .where(and(eq(workouts.userId, userId), eq(workouts.sourceIntegrationId, connection.id)));
      await tdb
        .delete(routines)
        .where(and(eq(routines.userId, userId), eq(routines.sourceIntegrationId, connection.id)));

      const importedExercises = await tdb
        .select({ id: exercises.id })
        .from(exercises)
        .where(and(eq(exercises.ownerId, userId), eq(exercises.sourceIntegrationId, connection.id)));
      const ids = importedExercises.map((exercise) => exercise.id);
      if (ids.length > 0) {
        const dependentPlans = await tdb
          .select({ exerciseId: routineExercises.exerciseId })
          .from(routineExercises)
          .innerJoin(routines, eq(routineExercises.routineId, routines.id))
          .where(
            and(
              eq(routines.userId, userId),
              isNull(routines.sourceIntegrationId),
              inArray(routineExercises.exerciseId, ids),
            ),
          );
        const dependentWorkouts = await tdb
          .select({ exerciseId: workoutExercises.exerciseId })
          .from(workoutExercises)
          .innerJoin(workouts, eq(workoutExercises.workoutId, workouts.id))
          .where(
            and(
              eq(workouts.userId, userId),
              isNull(workouts.sourceIntegrationId),
              inArray(workoutExercises.exerciseId, ids),
            ),
          );
        const retained = new Set(
          [
            ...dependentPlans.map((plan) => plan.exerciseId),
            ...dependentWorkouts.map((workout) => workout.exerciseId),
          ].filter((exerciseId): exerciseId is string => exerciseId !== null),
        );
        if (retained.size > 0) {
          await tdb
            .update(exercises)
            .set({ sourceIntegrationId: null, sourceExternalId: null, updatedAt: new Date() })
            .where(inArray(exercises.id, [...retained]));
        }
        const removable = ids.filter((id) => !retained.has(id));
        if (removable.length > 0) await tdb.delete(exercises).where(inArray(exercises.id, removable));
      }
      await tdb.delete(hevyBodyMeasurements).where(eq(hevyBodyMeasurements.connectionId, connection.id));
      await tdb.delete(hevyResources).where(eq(hevyResources.connectionId, connection.id));
      await tdb.delete(hevyConnections).where(eq(hevyConnections.id, connection.id));
    });
  } else {
    // Keep the copied data as ordinary RepLab-owned records, but discard credentials
    // and source payloads. Context associations remain attached to retained workouts.
    await db.transaction(async (tx) => {
      const tdb = tx as unknown as AppDb;
      await tdb.delete(hevyResources).where(eq(hevyResources.connectionId, connection.id));
      await tdb.delete(hevyConnections).where(eq(hevyConnections.id, connection.id));
    });
  }
  return true;
}

export async function countImportedRecords(
  db: AppDb,
  connectionId: string,
): Promise<Record<HevyResourceType, number>> {
  return connectionCounts(db, connectionId);
}

export function newConnectionId(): string {
  return randomUUID();
}

export function connectionCountsByType(): HevyResourceType[] {
  return [...RESOURCE_TYPES];
}

export function isPhase(value: string): value is HevySyncPhase {
  return [
    "workouts",
    "workout_events",
    "exercise_templates",
    "routine_folders",
    "routines",
    "body_measurements",
    "complete",
  ].includes(value);
}
