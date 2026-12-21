import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type {
  ExerciseMetric,
  ExerciseSnapshot,
  ExperimentStatus,
  LoadConvention,
  MealStatus,
  SetType,
  Units,
  WorkoutPlanSnapshot,
  WorkoutStatus,
} from "../types";

const createdAt = () => timestamp("created_at", { withTimezone: true }).defaultNow().notNull();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).defaultNow().notNull();

/* -------------------------------------------------------------------------- */
/* Better Auth core schema (see lib/auth.ts for matching model configuration)  */
/* -------------------------------------------------------------------------- */

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").default(false).notNull(),
  image: text("image"),
  timezone: text("timezone").default("UTC").notNull(),
  units: text("units").$type<Units>().default("kg").notNull(),
  weeklySessionGoal: smallint("weekly_session_goal"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  check(
    "users_weekly_session_goal_range",
    sql`${t.weeklySessionGoal} is null or ${t.weeklySessionGoal} between 1 and 14`,
  ),
]);

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [index("sessions_user_id_idx").on(t.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("accounts_user_id_idx").on(t.userId)],
);

export const verifications = pgTable(
  "verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verifications_identifier_idx").on(t.identifier)],
);

/* -------------------------------------------------------------------------- */
/* Hevy integration                                                           */
/* -------------------------------------------------------------------------- */

export const hevyConnections = pgTable(
  "hevy_connections",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    authType: text("auth_type").$type<"api_key" | "oauth">().notNull(),
    /** AES-256-GCM sealed JSON; never return this value from a route. */
    encryptedCredentials: text("encrypted_credentials").notNull(),
    hevyUserId: text("hevy_user_id"),
    hevyUsername: text("hevy_username"),
    status: text("status").$type<"connected" | "syncing" | "error">().default("connected").notNull(),
    syncPhase: text("sync_phase")
      .$type<
        | "workouts"
        | "workout_events"
        | "exercise_templates"
        | "routine_folders"
        | "routines"
        | "body_measurements"
        | "complete"
      >()
      .default("workouts")
      .notNull(),
    syncPage: integer("sync_page").default(1).notNull(),
    syncMode: text("sync_mode").$type<"initial" | "incremental" | null>(),
    syncStartedAt: timestamp("sync_started_at", { withTimezone: true }),
    syncLeaseUntil: timestamp("sync_lease_until", { withTimezone: true }),
    syncCursorAt: timestamp("sync_cursor_at", { withTimezone: true }),
    syncRequestedAt: timestamp("sync_requested_at", { withTimezone: true }),
    retryAfterAt: timestamp("retry_after_at", { withTimezone: true }),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    lastSyncError: text("last_sync_error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("hevy_connections_user_unique").on(t.userId),
    uniqueIndex("hevy_connections_hevy_user_unique").on(t.hevyUserId),
    index("hevy_connections_sync_idx").on(t.status, t.syncRequestedAt),
  ],
);

export const hevyResources = pgTable(
  "hevy_resources",
  {
    id: text("id").primaryKey(),
    connectionId: text("connection_id")
      .notNull()
      .references(() => hevyConnections.id, { onDelete: "cascade" }),
    resourceType: text("resource_type")
      .$type<"workout" | "exercise_template" | "routine" | "routine_folder" | "body_measurement">()
      .notNull(),
    externalId: text("external_id").notNull(),
    /** Local canonical id where a resource has been mapped into RepLab tables. */
    localRecordId: text("local_record_id"),
    sourceUpdatedAt: timestamp("source_updated_at", { withTimezone: true }),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    importedAt: timestamp("imported_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("hevy_resources_external_unique").on(t.connectionId, t.resourceType, t.externalId),
    index("hevy_resources_connection_type_idx").on(t.connectionId, t.resourceType),
  ],
);

export const hevyBodyMeasurements = pgTable(
  "hevy_body_measurements",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    connectionId: text("connection_id").references(() => hevyConnections.id, {
      onDelete: "set null",
    }),
    externalId: text("external_id").notNull(),
    date: text("date").notNull(),
    measurements: jsonb("measurements").$type<Record<string, number | string | null>>().notNull(),
    sourceUpdatedAt: timestamp("source_updated_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("hevy_body_measurements_external_unique").on(t.connectionId, t.externalId),
    index("hevy_body_measurements_user_date_idx").on(t.userId, t.date),
  ],
);

/* -------------------------------------------------------------------------- */
/* Exercise catalog                                                           */
/* -------------------------------------------------------------------------- */

export const exercises = pgTable(
  "exercises",
  {
    id: text("id").primaryKey(),
    /** null = built-in public catalog */
    ownerId: text("owner_id").references(() => users.id, { onDelete: "cascade" }),
    /** stable identifier for built-in exercises; null for custom exercises */
    slug: text("slug").unique(),
    name: text("name").notNull(),
    aliases: jsonb("aliases").$type<string[]>().default([]).notNull(),
    metric: text("metric").$type<ExerciseMetric>().notNull(),
    convention: text("convention").$type<LoadConvention | null>(),
    equipment: text("equipment").default("").notNull(),
    primaryMuscles: jsonb("primary_muscles").$type<string[]>().default([]).notNull(),
    secondaryMuscles: jsonb("secondary_muscles").$type<string[]>().default([]).notNull(),
    instructions: text("instructions"),
    sourceIntegrationId: text("source_integration_id").references(() => hevyConnections.id, {
      onDelete: "set null",
    }),
    sourceExternalId: text("source_external_id"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("exercises_owner_idx").on(t.ownerId),
    uniqueIndex("exercises_integration_external_unique")
      .on(t.sourceIntegrationId, t.sourceExternalId)
      .where(sql`${t.sourceIntegrationId} is not null and ${t.sourceExternalId} is not null`),
  ],
);

/* -------------------------------------------------------------------------- */
/* Routines                                                                   */
/* -------------------------------------------------------------------------- */

export const routines = pgTable(
  "routines",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    folder: text("folder"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    sourceIntegrationId: text("source_integration_id").references(() => hevyConnections.id, {
      onDelete: "set null",
    }),
    sourceExternalId: text("source_external_id"),
  },
  (t) => [
    index("routines_user_idx").on(t.userId, t.archivedAt),
    uniqueIndex("routines_integration_external_unique")
      .on(t.sourceIntegrationId, t.sourceExternalId)
      .where(sql`${t.sourceIntegrationId} is not null and ${t.sourceExternalId} is not null`),
  ],
);

export const routineExercises = pgTable(
  "routine_exercises",
  {
    id: text("id").primaryKey(),
    routineId: text("routine_id")
      .notNull()
      .references(() => routines.id, { onDelete: "cascade" }),
    exerciseId: text("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "restrict" }),
    position: integer("position").notNull(),
    restSeconds: integer("rest_seconds"),
    notes: text("notes"),
  },
  (t) => [index("routine_exercises_routine_idx").on(t.routineId, t.position)],
);

export const routineSets = pgTable(
  "routine_sets",
  {
    id: text("id").primaryKey(),
    routineExerciseId: text("routine_exercise_id")
      .notNull()
      .references(() => routineExercises.id, { onDelete: "cascade" }),
    setIndex: integer("set_index").notNull(),
    setType: text("set_type").$type<SetType>().default("normal").notNull(),
    targetRepsMin: integer("target_reps_min"),
    targetRepsMax: integer("target_reps_max"),
    targetLoadKg: doublePrecision("target_load_kg"),
    targetRpe: doublePrecision("target_rpe"),
    targetDurationSeconds: integer("target_duration_seconds"),
    targetDistanceM: doublePrecision("target_distance_m"),
  },
  (t) => [index("routine_sets_exercise_idx").on(t.routineExerciseId, t.setIndex)],
);

/* -------------------------------------------------------------------------- */
/* Workouts                                                                   */
/* -------------------------------------------------------------------------- */

export const workouts = pgTable(
  "workouts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sourceRoutineId: text("source_routine_id").references(() => routines.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    /** Historical snapshot of the routine plan at start time. */
    planSnapshot: jsonb("plan_snapshot").$type<WorkoutPlanSnapshot | null>(),
    status: text("status").$type<WorkoutStatus>().default("active").notNull(),
    startAt: timestamp("start_at", { withTimezone: true }).defaultNow().notNull(),
    endAt: timestamp("end_at", { withTimezone: true }),
    timezone: text("timezone").default("UTC").notNull(),
    /** Optimistic concurrency token for autosave. */
    version: integer("version").default(1).notNull(),
    /** Idempotency key of the last applied autosave mutation (for safe retries). */
    lastMutationId: text("last_mutation_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    sourceIntegrationId: text("source_integration_id").references(() => hevyConnections.id, {
      onDelete: "set null",
    }),
    sourceExternalId: text("source_external_id"),
    sourceUpdatedAt: timestamp("source_updated_at", { withTimezone: true }),
  },
  (t) => [
    index("workouts_user_start_idx").on(t.userId, t.startAt),
    index("workouts_user_status_idx").on(t.userId, t.status),
    uniqueIndex("workouts_integration_external_unique")
      .on(t.sourceIntegrationId, t.sourceExternalId)
      .where(sql`${t.sourceIntegrationId} is not null and ${t.sourceExternalId} is not null`),
    uniqueIndex("workouts_one_active_per_user")
      .on(t.userId)
      .where(sql`${t.status} = 'active'`),
  ],
);

export const workoutExercises = pgTable(
  "workout_exercises",
  {
    id: text("id").primaryKey(),
    workoutId: text("workout_id")
      .notNull()
      .references(() => workouts.id, { onDelete: "cascade" }),
    exerciseId: text("exercise_id").references(() => exercises.id, { onDelete: "set null" }),
    loggedPosition: integer("logged_position").notNull(),
    snapshot: jsonb("snapshot").$type<ExerciseSnapshot>().notNull(),
    /** Routed rest interval copied from the routine plan; null for ad-hoc exercises. */
    restSeconds: integer("rest_seconds"),
    notes: text("notes"),
    createdAt: createdAt(),
  },
  (t) => [index("workout_exercises_workout_idx").on(t.workoutId, t.loggedPosition)],
);

export const workoutSets = pgTable(
  "workout_sets",
  {
    id: text("id").primaryKey(),
    workoutExerciseId: text("workout_exercise_id")
      .notNull()
      .references(() => workoutExercises.id, { onDelete: "cascade" }),
    setIndex: integer("set_index").notNull(),
    setType: text("set_type").$type<SetType>().default("normal").notNull(),
    targetRepsMin: integer("target_reps_min"),
    targetRepsMax: integer("target_reps_max"),
    targetLoadKg: doublePrecision("target_load_kg"),
    targetRpe: doublePrecision("target_rpe"),
    targetDurationSeconds: integer("target_duration_seconds"),
    targetDistanceM: doublePrecision("target_distance_m"),
    actualLoadKg: doublePrecision("actual_load_kg"),
    actualReps: integer("actual_reps"),
    actualRpe: doublePrecision("actual_rpe"),
    durationSeconds: integer("duration_seconds"),
    distanceM: doublePrecision("distance_m"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [index("workout_sets_exercise_idx").on(t.workoutExerciseId, t.setIndex)],
);

/* -------------------------------------------------------------------------- */
/* Pre-workout context (check-ins)                                            */
/* -------------------------------------------------------------------------- */

export const checkIns = pgTable(
  "check_ins",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** At most one check-in per workout; nullable for unpaired check-ins. */
    workoutId: text("workout_id").references(() => workouts.id, { onDelete: "set null" }),
    capturedAt: timestamp("captured_at", { withTimezone: true }).defaultNow().notNull(),
    sleepHours: doublePrecision("sleep_hours"),
    sleepQuality: smallint("sleep_quality"),
    energy: smallint("energy"),
    mealTimingMinutes: integer("meal_timing_minutes"),
    mealStatus: text("meal_status").$type<MealStatus | null>(),
    caffeineUsed: boolean("caffeine_used"),
    caffeineMg: integer("caffeine_mg"),
    stress: smallint("stress"),
    hydrationFeeling: smallint("hydration_feeling"),
    soreness: smallint("soreness"),
    notes: text("notes"),
    tags: jsonb("tags").$type<string[]>().default([]).notNull(),
    retrospective: boolean("retrospective").default(false).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("check_ins_user_idx").on(t.userId, t.capturedAt),
    uniqueIndex("check_ins_workout_unique").on(t.workoutId),
  ],
);

/* -------------------------------------------------------------------------- */
/* Observational experiments                                                  */
/* -------------------------------------------------------------------------- */

export const experiments = pgTable(
  "experiments",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    question: text("question"),
    factor: text("factor").notNull(),
    categories: jsonb("categories").$type<Record<string, unknown>>().notNull(),
    exerciseId: text("exercise_id").references(() => exercises.id, { onDelete: "set null" }),
    outcome: text("outcome").notNull(),
    filters: jsonb("filters").$type<Record<string, unknown>>(),
    targetN: integer("target_n"),
    dateRangeStart: timestamp("date_range_start", { withTimezone: true }),
    dateRangeEnd: timestamp("date_range_end", { withTimezone: true }),
    registrationVersion: integer("registration_version").default(1).notNull(),
    registeredAt: timestamp("registered_at", { withTimezone: true }).defaultNow().notNull(),
    status: text("status").$type<ExperimentStatus>().default("active").notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("experiments_user_idx").on(t.userId, t.status)],
);

export const experimentVersions = pgTable(
  "experiment_versions",
  {
    id: text("id").primaryKey(),
    experimentId: text("experiment_id")
      .notNull()
      .references(() => experiments.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    criteria: jsonb("criteria").$type<Record<string, unknown>>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("experiment_versions_unique").on(t.experimentId, t.version)],
);

export const experimentObservations = pgTable(
  "experiment_observations",
  {
    id: text("id").primaryKey(),
    experimentId: text("experiment_id")
      .notNull()
      .references(() => experiments.id, { onDelete: "cascade" }),
    workoutId: text("workout_id")
      .notNull()
      .references(() => workouts.id, { onDelete: "cascade" }),
    criteriaVersion: integer("criteria_version").notNull(),
    included: boolean("included").notNull(),
    reason: text("reason"),
    createdAt: createdAt(),
  },
  (t) => [
    index("experiment_observations_experiment_idx").on(t.experimentId),
    uniqueIndex("experiment_observations_unique").on(t.experimentId, t.workoutId, t.criteriaVersion),
  ],
);

/* -------------------------------------------------------------------------- */
/* Consent                                                                    */
/* -------------------------------------------------------------------------- */

export const consents = pgTable(
  "consents",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    purpose: text("purpose").notNull(),
    version: text("version").notNull(),
    grantedAt: timestamp("granted_at", { withTimezone: true }),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
  },
  (t) => [index("consents_user_idx").on(t.userId, t.purpose)],
);

export type UserRow = typeof users.$inferSelect;
export type ExerciseRow = typeof exercises.$inferSelect;
export type RoutineRow = typeof routines.$inferSelect;
export type WorkoutRow = typeof workouts.$inferSelect;
export type CheckInRow = typeof checkIns.$inferSelect;
export type ExperimentRow = typeof experiments.$inferSelect;
export type HevyConnectionRow = typeof hevyConnections.$inferSelect;
