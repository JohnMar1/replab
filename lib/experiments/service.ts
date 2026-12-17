import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { AppDb } from "../db";
import { experimentObservations, experimentVersions, experiments, users } from "../db/schema";
import {
  contextFactors,
  getOutcome,
  listRoutineFilterOptions,
  normalizeExplorerFilters,
  outcomesForMetric,
  type ExplorerFilters,
} from "../analytics/context";
import { listExerciseRefs } from "../analytics/engine";
import { loadAnalyticsWorkouts } from "../analytics/repository";
import type { AnalyticsWorkout } from "../analytics/types";
import type { ExperimentStatus, ExerciseMetric, LoadConvention } from "../types";
import { experimentInputSchema, type ExperimentInput } from "../validation/experiments";
import {
  classifyExperimentTiming,
  criteriaAreEqual,
  describeExperimentFilters,
  evaluateExperiment,
  type ExperimentCriteria,
  type ExperimentEvaluation,
  type ExperimentTiming,
} from "./engine";

export type ExperimentMutationResult =
  | { ok: true; experimentId: string; version: number }
  | { ok: false; code: "validation" | "not_found"; error: string };

export interface ExperimentVersionView {
  id: string;
  version: number;
  criteria: ExperimentCriteria;
  createdAt: string;
  timing: ExperimentTiming;
}

export interface ExperimentDetailView {
  id: string;
  title: string;
  question: string | null;
  factor: string;
  categories: { groups: [string, string]; description: string };
  exerciseId: string | null;
  outcome: string;
  filters: ExplorerFilters;
  targetN: number | null;
  dateRangeStart: string | null;
  dateRangeEnd: string | null;
  registrationVersion: number;
  registeredAt: string;
  status: ExperimentStatus;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  versions: ExperimentVersionView[];
  currentCriteria: ExperimentCriteria;
  currentTiming: ExperimentTiming;
  filterSummary: string;
}

export interface ExperimentSummaryView {
  id: string;
  title: string;
  question: string | null;
  status: ExperimentStatus;
  archivedAt: string | null;
  updatedAt: string;
  registrationVersion: number;
  factor: string;
  categories: [string, string];
  exerciseName: string;
  outcome: string;
  outcomeUnit: string;
  targetN: number | null;
  dateRangeStart: string | null;
  dateRangeEnd: string | null;
  timing: ExperimentTiming;
  resultStatus: string;
  includedCount: number;
  excludedCount: number;
  totalCompletedWorkouts: number;
  groupCounts: [number, number];
  latestVersionAt: string;
}

export interface ExperimentListResult {
  experiments: ExperimentSummaryView[];
  availableExerciseCount: number;
}

export interface ExperimentResultsView {
  experiment: ExperimentDetailView;
  result: ExperimentEvaluation;
}

type VersionRow = typeof experimentVersions.$inferSelect;

function firstIssue(error: { issues: { message: string }[] }): string {
  return error.issues[0]?.message ?? "Check the experiment details and try again.";
}

function asCriteria(value: Record<string, unknown>): ExperimentCriteria {
  return value as unknown as ExperimentCriteria;
}

function asJson(value: unknown): Record<string, unknown> {
  return value as Record<string, unknown>;
}

function dateKeyToRowStart(dateKey: string | null): Date | null {
  return dateKey ? new Date(`${dateKey}T00:00:00.000Z`) : null;
}

function dateKeyToRowEnd(dateKey: string | null): Date | null {
  return dateKey ? new Date(`${dateKey}T23:59:59.999Z`) : null;
}

async function loadUserTimezone(db: AppDb, userId: string): Promise<string> {
  const [row] = await db.select({ timezone: users.timezone }).from(users).where(eq(users.id, userId)).limit(1);
  return row?.timezone || "UTC";
}

interface BuildCriteriaResult {
  ok: true;
  criteria: ExperimentCriteria;
  exerciseId: string | null;
}

interface BuildCriteriaFailure {
  ok: false;
  error: string;
}

function buildCriteria(
  input: ExperimentInput,
  options: {
    workouts: AnalyticsWorkout[];
    existing?: ExperimentCriteria;
    existingExerciseId?: string | null;
    timezone: string;
  },
): BuildCriteriaResult | BuildCriteriaFailure {
  const factor = contextFactors.find((item) => item.id === input.factor);
  if (!factor) return { ok: false, error: "Choose a valid context factor." };

  const refs = listExerciseRefs(options.workouts);
  const selectedRef = refs.find((ref) => ref.key === input.exerciseKey) ?? null;
  const sameExerciseExisting =
    options.existing && options.existing.exerciseKey === input.exerciseKey ? options.existing : null;

  if (!selectedRef && !sameExerciseExisting) {
    return {
      ok: false,
      error: "Choose an exercise from your completed workouts. Finish a session with it first.",
    };
  }

  const exerciseName = selectedRef?.name ?? sameExerciseExisting!.exerciseName;
  const metric: ExerciseMetric = selectedRef?.snapshot.metric ?? sameExerciseExisting!.metric;
  const convention: LoadConvention | null =
    selectedRef?.snapshot.convention ?? sameExerciseExisting!.convention;

  const supportedOutcomes = outcomesForMetric(metric);
  if (!supportedOutcomes.some((outcome) => outcome.id === input.outcome)) {
    const outcomeLabel = getOutcome(input.outcome)?.label ?? input.outcome;
    return {
      ok: false,
      error: `"${outcomeLabel}" is not supported for ${exerciseName}. Choose an outcome that matches this exercise metric.`,
    };
  }

  const routineOptions = listRoutineFilterOptions(options.workouts);
  const filters = normalizeExplorerFilters(input.filters, routineOptions);
  if (
    input.filters.routine !== "all" &&
    filters.routine !== input.filters.routine
  ) {
    return { ok: false, error: "The selected routine filter is not available in your completed workouts." };
  }
  const routineLabel =
    filters.routine === "all"
      ? null
      : routineOptions.find((option) => option.value === filters.routine)?.label ?? null;

  const categories: [string, string] = [factor.groups[0], factor.groups[1]];
  return {
    ok: true,
    exerciseId: selectedRef?.exerciseId ?? options.existingExerciseId ?? null,
    criteria: {
      factor: factor.id,
      categories,
      factorDescription: factor.description,
      exerciseKey: selectedRef?.key ?? sameExerciseExisting!.exerciseKey,
      exerciseName,
      metric,
      convention,
      outcome: input.outcome,
      filters,
      routineLabel,
      targetN: input.targetN,
      dateRangeStart: input.dateRangeStart,
      dateRangeEnd: input.dateRangeEnd,
      timezone: options.existing?.timezone ?? options.timezone,
    },
  };
}

function criteriaColumns(criteria: ExperimentCriteria) {
  return {
    factor: criteria.factor,
    categories: {
      groups: criteria.categories,
      description: criteria.factorDescription,
    } as Record<string, unknown>,
    outcome: criteria.outcome,
    filters: criteria.filters as unknown as Record<string, unknown>,
    targetN: criteria.targetN,
    dateRangeStart: dateKeyToRowStart(criteria.dateRangeStart),
    dateRangeEnd: dateKeyToRowEnd(criteria.dateRangeEnd),
  };
}

async function syncObservations(
  db: AppDb,
  experimentId: string,
  criteriaVersion: number,
  evaluation: ExperimentEvaluation,
) {
  const existing = await db
    .select({
      workoutId: experimentObservations.workoutId,
      included: experimentObservations.included,
      reason: experimentObservations.reason,
    })
    .from(experimentObservations)
    .where(
      and(
        eq(experimentObservations.experimentId, experimentId),
        eq(experimentObservations.criteriaVersion, criteriaVersion),
      ),
    );

  const existingMap = new Map(existing.map((row) => [row.workoutId, row]));
  const unchanged =
    existing.length === evaluation.observations.length &&
    evaluation.observations.every((row) => {
      const stored = existingMap.get(row.workoutId);
      return stored !== undefined && stored.included === row.included && stored.reason === row.reason;
    });
  if (unchanged) return;

  await db.transaction(async (tx) => {
    await tx
      .delete(experimentObservations)
      .where(
        and(
          eq(experimentObservations.experimentId, experimentId),
          eq(experimentObservations.criteriaVersion, criteriaVersion),
        ),
      );
    if (evaluation.observations.length > 0) {
      await tx.insert(experimentObservations).values(
        evaluation.observations.map((row) => ({
          id: randomUUID(),
          experimentId,
          workoutId: row.workoutId,
          criteriaVersion,
          included: row.included,
          reason: row.reason,
        })),
      );
    }
  });
}

export async function createExperiment(
  db: AppDb,
  userId: string,
  rawInput: unknown,
): Promise<ExperimentMutationResult> {
  const parsed = experimentInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, code: "validation", error: firstIssue(parsed.error) };
  }

  const [workouts, timezone] = await Promise.all([
    loadAnalyticsWorkouts(db, userId),
    loadUserTimezone(db, userId),
  ]);
  const built = buildCriteria(parsed.data, { workouts, timezone });
  if (!built.ok) return { ok: false, code: "validation", error: built.error };

  const experimentId = randomUUID();
  const now = new Date();
  const criteria = built.criteria;

  await db.transaction(async (tx) => {
    await tx.insert(experiments).values({
      id: experimentId,
      userId,
      title: parsed.data.title,
      question: parsed.data.question,
      exerciseId: built.exerciseId,
      ...criteriaColumns(criteria),
      registrationVersion: 1,
      registeredAt: now,
      status: "active",
      createdAt: now,
      updatedAt: now,
    });
    await tx.insert(experimentVersions).values({
      id: randomUUID(),
      experimentId,
      version: 1,
      criteria: asJson(criteria),
      createdAt: now,
    });
  });

  const evaluation = evaluateExperiment(workouts, criteria, now.toISOString());
  await syncObservations(db, experimentId, 1, evaluation);
  return { ok: true, experimentId, version: 1 };
}

export async function updateExperiment(
  db: AppDb,
  userId: string,
  experimentId: string,
  rawInput: unknown,
): Promise<ExperimentMutationResult> {
  const [existingRow] = await db
    .select()
    .from(experiments)
    .where(and(eq(experiments.id, experimentId), eq(experiments.userId, userId)))
    .limit(1);
  if (!existingRow) {
    return { ok: false, code: "not_found", error: "Experiment not found." };
  }
  if (existingRow.status === "archived") {
    return {
      ok: false,
      code: "validation",
      error: "Archived experiments are read-only. Repeat the experiment with new criteria instead.",
    };
  }

  const parsed = experimentInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, code: "validation", error: firstIssue(parsed.error) };
  }

  const versions = await db
    .select()
    .from(experimentVersions)
    .where(eq(experimentVersions.experimentId, experimentId))
    .orderBy(desc(experimentVersions.version));
  const currentVersionRow =
    versions.find((version) => version.version === existingRow.registrationVersion) ?? versions[0];
  if (!currentVersionRow) {
    return { ok: false, code: "validation", error: "Experiment criteria history is missing." };
  }
  const currentCriteria = asCriteria(currentVersionRow.criteria);

  const [workouts, timezone] = await Promise.all([
    loadAnalyticsWorkouts(db, userId),
    loadUserTimezone(db, userId),
  ]);
  const built = buildCriteria(parsed.data, {
    workouts,
    existing: currentCriteria,
    existingExerciseId: existingRow.exerciseId,
    timezone,
  });
  if (!built.ok) return { ok: false, code: "validation", error: built.error };

  const criteria = built.criteria;
  const criteriaChanged = !criteriaAreEqual(currentCriteria, criteria);
  const nextVersion = criteriaChanged
    ? existingRow.registrationVersion + 1
    : existingRow.registrationVersion;
  const now = new Date();

  await db.transaction(async (tx) => {
    await tx
      .update(experiments)
      .set({
        title: parsed.data.title,
        question: parsed.data.question,
        exerciseId: built.exerciseId,
        ...criteriaColumns(criteria),
        registrationVersion: nextVersion,
        updatedAt: now,
      })
      .where(and(eq(experiments.id, experimentId), eq(experiments.userId, userId)));
    if (criteriaChanged) {
      await tx.insert(experimentVersions).values({
        id: randomUUID(),
        experimentId,
        version: nextVersion,
        criteria: asJson(criteria),
        createdAt: now,
      });
    }
  });

  if (criteriaChanged) {
    const evaluation = evaluateExperiment(workouts, criteria, now.toISOString());
    await syncObservations(db, experimentId, nextVersion, evaluation);
  }

  return { ok: true, experimentId, version: nextVersion };
}

export async function setExperimentArchived(
  db: AppDb,
  userId: string,
  experimentId: string,
  archived: boolean,
): Promise<boolean> {
  const rows = await db
    .update(experiments)
    .set({
      status: archived ? "archived" : "active",
      archivedAt: archived ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(and(eq(experiments.id, experimentId), eq(experiments.userId, userId)))
    .returning({ id: experiments.id });
  return rows.length > 0;
}

export async function deleteExperiment(
  db: AppDb,
  userId: string,
  experimentId: string,
): Promise<boolean> {
  const rows = await db
    .delete(experiments)
    .where(and(eq(experiments.id, experimentId), eq(experiments.userId, userId)))
    .returning({ id: experiments.id });
  return rows.length > 0;
}

function toVersionView(row: VersionRow): ExperimentVersionView {
  const criteria = asCriteria(row.criteria);
  const createdAt = row.createdAt.toISOString();
  return {
    id: row.id,
    version: row.version,
    criteria,
    createdAt,
    timing: classifyExperimentTiming(criteria, createdAt),
  };
}

export async function getExperimentDetailView(
  db: AppDb,
  userId: string,
  experimentId: string,
): Promise<ExperimentDetailView | null> {
  const [row] = await db
    .select()
    .from(experiments)
    .where(and(eq(experiments.id, experimentId), eq(experiments.userId, userId)))
    .limit(1);
  if (!row) return null;

  const versionRows = await db
    .select()
    .from(experimentVersions)
    .where(eq(experimentVersions.experimentId, experimentId))
    .orderBy(desc(experimentVersions.version));
  const versions = versionRows.map(toVersionView);
  const current =
    versions.find((version) => version.version === row.registrationVersion) ?? versions[0];
  if (!current) return null;

  return {
    id: row.id,
    title: row.title,
    question: row.question,
    factor: current.criteria.factor,
    categories: {
      groups: current.criteria.categories,
      description: current.criteria.factorDescription,
    },
    exerciseId: row.exerciseId,
    outcome: current.criteria.outcome,
    filters: current.criteria.filters,
    targetN: current.criteria.targetN,
    dateRangeStart: current.criteria.dateRangeStart,
    dateRangeEnd: current.criteria.dateRangeEnd,
    registrationVersion: row.registrationVersion,
    registeredAt: row.registeredAt.toISOString(),
    status: row.status,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    versions,
    currentCriteria: current.criteria,
    currentTiming: current.timing,
    filterSummary: describeExperimentFilters(current.criteria),
  };
}

export async function getExperimentResults(
  db: AppDb,
  userId: string,
  experimentId: string,
): Promise<ExperimentResultsView | null> {
  const detail = await getExperimentDetailView(db, userId, experimentId);
  if (!detail) return null;

  const currentVersion =
    detail.versions.find((version) => version.version === detail.registrationVersion) ??
    detail.versions[0];
  const workouts = await loadAnalyticsWorkouts(db, userId);
  const result = evaluateExperiment(workouts, detail.currentCriteria, currentVersion.createdAt);
  await syncObservations(db, detail.id, currentVersion.version, result);
  return { experiment: detail, result };
}

export async function listExperimentSummaries(
  db: AppDb,
  userId: string,
): Promise<ExperimentListResult> {
  const rows = await db
    .select()
    .from(experiments)
    .where(eq(experiments.userId, userId))
    .orderBy(desc(experiments.updatedAt));
  const workouts = await loadAnalyticsWorkouts(db, userId);
  const refs = listExerciseRefs(workouts);
  if (rows.length === 0) {
    return { experiments: [], availableExerciseCount: refs.length };
  }

  const versionRows = await db
    .select()
    .from(experimentVersions)
    .where(
      inArray(
        experimentVersions.experimentId,
        rows.map((row) => row.id),
      ),
    );

  const versionMap = new Map<string, VersionRow>();
  for (const version of versionRows) {
    versionMap.set(`${version.experimentId}:${version.version}`, version);
  }

  const summaries: ExperimentSummaryView[] = [];
  for (const row of rows) {
    const versionRow = versionMap.get(`${row.id}:${row.registrationVersion}`);
    if (!versionRow) continue;
    const criteria = asCriteria(versionRow.criteria);
    const createdAt = versionRow.createdAt.toISOString();
    const evaluation = evaluateExperiment(workouts, criteria, createdAt);
    const outcome = getOutcome(criteria.outcome);
    summaries.push({
      id: row.id,
      title: row.title,
      question: row.question,
      status: row.status,
      archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
      updatedAt: row.updatedAt.toISOString(),
      registrationVersion: row.registrationVersion,
      factor: criteria.factor,
      categories: criteria.categories,
      exerciseName: criteria.exerciseName,
      outcome: outcome?.label ?? criteria.outcome,
      outcomeUnit: outcome?.unit ?? "kg",
      targetN: criteria.targetN,
      dateRangeStart: criteria.dateRangeStart,
      dateRangeEnd: criteria.dateRangeEnd,
      timing: classifyExperimentTiming(criteria, createdAt),
      resultStatus: evaluation.status,
      includedCount: evaluation.includedCount,
      excludedCount: evaluation.excludedCount,
      totalCompletedWorkouts: evaluation.totalCompletedWorkouts,
      groupCounts: [evaluation.groups[0].n, evaluation.groups[1].n],
      latestVersionAt: createdAt,
    });
  }

  return { experiments: summaries, availableExerciseCount: refs.length };
}

/** Builds prefilled criteria for repeating an experiment as a new one. */
export function repeatTitle(sourceTitle: string): string {
  return `${sourceTitle} (repeat)`.slice(0, 100);
}
