import type { ExerciseSnapshot } from "../types";
import {
  buildExerciseProgress,
  completedWorkouts,
  exerciseComparableKey,
  isWorkingSet,
  listExerciseRefs,
  median,
  weeklyFrequency,
  type MetricUnit,
} from "./engine";
import {
  buildContextExplorer,
  type ExplorerRow,
  type FactorId,
  type OutcomeDefinition,
} from "./context";
import { addDaysToDateKey, localDateKey, startOfWeekMonday } from "./dates";
import type { AnalyticsWorkout } from "./types";

/* -------------------------------------------------------------------------- */
/* Shared sample-size policy                                                  */
/* -------------------------------------------------------------------------- */

export type SampleTier = "insufficient" | "exploratory" | "descriptive";

export const SAMPLE_TIER_MINIMUMS = {
  exploratory: 3,
  descriptive: 8,
} as const;

const SAMPLE_TIER_LABELS: Record<SampleTier, string> = {
  insufficient: "Insufficient observations",
  exploratory: "Exploratory",
  descriptive: "Descriptive",
};

/** n < 3 insufficient, 3–7 exploratory, 8+ descriptive. */
export function sampleTier(n: number): SampleTier {
  if (!Number.isFinite(n) || n < SAMPLE_TIER_MINIMUMS.exploratory) return "insufficient";
  if (n < SAMPLE_TIER_MINIMUMS.descriptive) return "exploratory";
  return "descriptive";
}

export function sampleTierLabel(tier: SampleTier): string {
  return SAMPLE_TIER_LABELS[tier];
}

function tierFromExplorerStatus(status: string): SampleTier {
  if (status === "Descriptive comparison") return "descriptive";
  if (status === "Exploratory comparison") return "exploratory";
  return "insufficient";
}

/* -------------------------------------------------------------------------- */
/* Formatting helpers (pure, no UI imports)                                   */
/* -------------------------------------------------------------------------- */

function formatNumber(value: number, digits = 1): string {
  return new Intl.NumberFormat("en", { maximumFractionDigits: digits }).format(value);
}

function displayWeight(kg: number, units: "kg" | "lb"): number {
  return units === "lb" ? kg / 0.45359237 : kg;
}

function formatWeight(kg: number, units: "kg" | "lb", digits = 1): string {
  return `${formatNumber(displayWeight(kg, units), digits)} ${units}`;
}

function signedNumber(value: number, digits = 1): string {
  const rounded = Number(value.toFixed(digits));
  const sign = rounded > 0 ? "+" : rounded < 0 ? "-" : "";
  return `${sign}${formatNumber(Math.abs(rounded), digits)}`;
}

function formatDurationText(seconds: number): string {
  const totalMinutes = Math.round(seconds / 60);
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}

function formatOutcomeValue(value: number, unit: MetricUnit, units: "kg" | "lb"): string {
  if (unit === "kg") return formatWeight(value, units);
  if (unit === "seconds") return `${formatNumber(value, 1)} s`;
  if (unit === "reps") return `${formatNumber(value, 1)} reps`;
  return `${formatNumber(value, 1)} m`;
}

function formatOutcomeDifference(delta: number, unit: MetricUnit, units: "kg" | "lb"): string {
  if (unit === "kg") {
    return `${signedNumber(displayWeight(delta, units), 1)} ${units}`;
  }
  if (unit === "seconds") return `${signedNumber(delta, 1)} s`;
  if (unit === "reps") return `${signedNumber(delta, 1)} reps`;
  return `${signedNumber(delta, 1)} m`;
}

function inRange(workout: AnalyticsWorkout, sinceMs: number | null): boolean {
  return sinceMs === null || new Date(workout.startAt).getTime() >= sinceMs;
}

function sortedCompletedNewestFirst(workouts: AnalyticsWorkout[]): AnalyticsWorkout[] {
  return completedWorkouts(workouts)
    .slice()
    .sort((a, b) => b.startAt.localeCompare(a.startAt) || a.id.localeCompare(b.id));
}

/* -------------------------------------------------------------------------- */
/* Session duration trend                                                     */
/* -------------------------------------------------------------------------- */

export interface SessionDurationPoint {
  workoutId: string;
  title: string;
  startAt: string;
  dateKey: string;
  timezone: string;
  durationSeconds: number;
}

export interface SessionDurationTrend {
  points: SessionDurationPoint[];
  n: number;
  medianSeconds: number | null;
  shortestSeconds: number | null;
  longestSeconds: number | null;
  status: SampleTier;
  statusLabel: string;
  caveats: string[];
}

const DURATION_CAVEATS = [
  "Duration is measured between the recorded start and end timestamps of each completed session, including rest and transitions. Displayed minutes are rounded to the nearest minute.",
  "Only completed sessions are included; active drafts and abandoned workouts are excluded.",
  "At least 3 sessions are needed for an exploratory summary and 8 for a descriptive summary. No readiness or recovery score is derived.",
];

export function buildSessionDurationTrend(
  workouts: AnalyticsWorkout[],
  options: { since?: Date | null } = {},
): SessionDurationTrend {
  const sinceMs = options.since ? options.since.getTime() : null;
  const completed = completedWorkouts(workouts)
    .filter((workout) => inRange(workout, sinceMs))
    .slice()
    .sort((a, b) => a.startAt.localeCompare(b.startAt) || a.id.localeCompare(b.id));

  const points: SessionDurationPoint[] = [];
  for (const workout of completed) {
    if (workout.endAt === null) continue;
    const startMs = new Date(workout.startAt).getTime();
    const endMs = new Date(workout.endAt).getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue;
    points.push({
      workoutId: workout.id,
      title: workout.title,
      startAt: workout.startAt,
      dateKey: localDateKey(workout.startAt, workout.timezone),
      timezone: workout.timezone,
      durationSeconds: Math.max(0, Math.round((endMs - startMs) / 1000)),
    });
  }

  const durations = points.map((point) => point.durationSeconds);
  const n = points.length;
  const status = sampleTier(n);
  return {
    points,
    n,
    medianSeconds: median(durations),
    shortestSeconds: n ? Math.min(...durations) : null,
    longestSeconds: n ? Math.max(...durations) : null,
    status,
    statusLabel: sampleTierLabel(status),
    caveats: DURATION_CAVEATS,
  };
}

/* -------------------------------------------------------------------------- */
/* Training consistency                                                       */
/* -------------------------------------------------------------------------- */

export interface ConsistencyWeekPoint {
  weekStart: string;
  count: number;
  active: boolean;
}

export interface TrainingConsistency {
  totalSessions: number;
  /** Distinct Monday-based weeks with at least one completed session (all history). */
  activeWeeks: number;
  firstWeekStart: string | null;
  /** Trailing window of Monday-based weeks ending with the current week. */
  windowWeeks: number;
  windowPoints: ConsistencyWeekPoint[];
  windowSessions: number;
  windowActiveWeeks: number;
  /**
   * Consecutive active weeks ending at the current week when it has a session,
   * otherwise at the previous week. Any empty week resets the streak to zero.
   */
  currentStreakWeeks: number;
  /** Longest run of consecutive active weeks anywhere in the completed history. */
  longestStreakWeeks: number;
  status: SampleTier;
  statusLabel: string;
  definitions: string[];
}

const CONSISTENCY_DEFINITIONS = [
  "Weeks run Monday through Sunday, assigned from the session start date in the timezone captured when it was logged.",
  "Only completed sessions count; active drafts and abandoned workouts are excluded.",
  "Current streak: consecutive weeks with at least one completed session, ending with the current week if it has a session or otherwise with the previous week. A week with no completed session ends the streak.",
  "Longest streak: the longest run of consecutive weeks with at least one completed session across all recorded history.",
  "Sample-size labels count completed sessions (n < 3 insufficient, 3–7 exploratory, 8+ descriptive). There is no composite readiness score.",
];

export function buildTrainingConsistency(
  workouts: AnalyticsWorkout[],
  timezone: string,
  options: { now?: Date; windowWeeks?: number } = {},
): TrainingConsistency {
  const now = options.now ?? new Date();
  const windowWeeks = Math.max(1, Math.floor(options.windowWeeks ?? 8));
  const completed = completedWorkouts(workouts);

  const countsByWeek = new Map<string, number>();
  for (const workout of completed) {
    const dateKey = localDateKey(workout.startAt, workout.timezone);
    const weekStart = startOfWeekMonday(dateKey);
    countsByWeek.set(weekStart, (countsByWeek.get(weekStart) ?? 0) + 1);
  }

  const activeWeekKeys = [...countsByWeek.keys()].sort();
  let longestStreakWeeks = 0;
  let runningStreak = 0;
  let previousWeek: string | null = null;
  for (const weekStart of activeWeekKeys) {
    if (previousWeek !== null && addDaysToDateKey(previousWeek, 7) === weekStart) {
      runningStreak += 1;
    } else {
      runningStreak = 1;
    }
    longestStreakWeeks = Math.max(longestStreakWeeks, runningStreak);
    previousWeek = weekStart;
  }

  const currentWeekStart = startOfWeekMonday(localDateKey(now, timezone));
  let cursor = countsByWeek.has(currentWeekStart)
    ? currentWeekStart
    : addDaysToDateKey(currentWeekStart, -7);
  let currentStreakWeeks = 0;
  while (countsByWeek.has(cursor)) {
    currentStreakWeeks += 1;
    cursor = addDaysToDateKey(cursor, -7);
  }

  const recent = weeklyFrequency(workouts, timezone, { weeks: windowWeeks, now });
  const windowPoints: ConsistencyWeekPoint[] = recent.map((point) => ({
    weekStart: point.weekStart,
    count: point.count,
    active: point.count > 0,
  }));
  const totalSessions = completed.length;
  const status = sampleTier(totalSessions);

  return {
    totalSessions,
    activeWeeks: activeWeekKeys.length,
    firstWeekStart: activeWeekKeys[0] ?? null,
    windowWeeks,
    windowPoints,
    windowSessions: windowPoints.reduce((sum, point) => sum + point.count, 0),
    windowActiveWeeks: windowPoints.filter((point) => point.active).length,
    currentStreakWeeks,
    longestStreakWeeks,
    status,
    statusLabel: sampleTierLabel(status),
    definitions: CONSISTENCY_DEFINITIONS,
  };
}

/* -------------------------------------------------------------------------- */
/* Repeat-load rep performance                                                */
/* -------------------------------------------------------------------------- */

const WEIGHTED_REP_METRICS = new Set(["load", "weighted_bodyweight", "assisted_bodyweight"]);

export interface RepeatLoadObservation {
  workoutId: string;
  title: string;
  startAt: string;
  dateKey: string;
  timezone: string;
  /** Highest completed working-set reps at this exact recorded load in the session. */
  bestReps: number;
  /** Working sets completed at this exact load in the session. */
  setCount: number;
}

export interface RepeatLoadGroup {
  key: string;
  exerciseKey: string;
  exerciseId: string | null;
  exerciseName: string;
  snapshot: ExerciseSnapshot;
  loadKg: number;
  observations: RepeatLoadObservation[];
  n: number;
  status: SampleTier;
  statusLabel: string;
  /** Only populated with at least 3 session observations at this load. */
  earliest: RepeatLoadObservation | null;
  latest: RepeatLoadObservation | null;
  repChange: number | null;
  percentChange: number | null;
}

export interface RepeatLoadPerformance {
  groups: RepeatLoadGroup[];
  caveats: string[];
}

const REPEAT_LOAD_CAVEATS = [
  "Only completed normal working sets count; warm-up, drop, failure and incomplete sets are excluded.",
  "Loads are grouped at the exact recorded value in kilograms (rounded to 0.01 kg); converted or rounded loads are never merged.",
  "Each completed workout contributes at most one observation per exercise and load: the highest working-set reps at that load.",
  "Exercises are grouped by exercise identity, metric and load convention so different logging conventions are never mixed.",
  "Latest vs earliest is shown only when at least 3 sessions exist at that load (3–7 exploratory, 8+ descriptive).",
];

interface MutableRepeatLoadGroup {
  key: string;
  exerciseKey: string;
  exerciseId: string | null;
  snapshot: ExerciseSnapshot;
  loadKg: number;
  observations: Map<string, RepeatLoadObservation>;
}

export function buildRepeatLoadPerformance(
  workouts: AnalyticsWorkout[],
  options: { since?: Date | null } = {},
): RepeatLoadPerformance {
  const sinceMs = options.since ? options.since.getTime() : null;
  const completed = completedWorkouts(workouts)
    .filter((workout) => inRange(workout, sinceMs))
    .slice()
    .sort((a, b) => a.startAt.localeCompare(b.startAt) || a.id.localeCompare(b.id));

  const groups = new Map<string, MutableRepeatLoadGroup>();

  for (const workout of completed) {
    const dateKey = localDateKey(workout.startAt, workout.timezone);
    for (const exercise of workout.exercises) {
      if (!WEIGHTED_REP_METRICS.has(exercise.snapshot.metric)) continue;
      const exerciseKey = exerciseComparableKey(exercise);

      const perLoad = new Map<number, { bestReps: number; setCount: number }>();
      for (const set of exercise.sets) {
        if (!isWorkingSet(set)) continue;
        if (
          set.actualLoadKg === null ||
          set.actualReps === null ||
          set.actualReps <= 0 ||
          !Number.isFinite(set.actualLoadKg)
        ) {
          continue;
        }
        const loadKg = Math.round(set.actualLoadKg * 100) / 100;
        const current = perLoad.get(loadKg);
        if (current) {
          current.bestReps = Math.max(current.bestReps, set.actualReps);
          current.setCount += 1;
        } else {
          perLoad.set(loadKg, { bestReps: set.actualReps, setCount: 1 });
        }
      }

      for (const [loadKg, stats] of perLoad) {
        const key = `${exerciseKey}@${loadKg}`;
        let group = groups.get(key);
        if (!group) {
          group = {
            key,
            exerciseKey,
            exerciseId: exercise.exerciseId,
            snapshot: exercise.snapshot,
            loadKg,
            observations: new Map(),
          };
          groups.set(key, group);
        }
        const existing = group.observations.get(workout.id);
        if (existing) {
          // Duplicate exercise entries in one workout still yield one observation.
          existing.bestReps = Math.max(existing.bestReps, stats.bestReps);
          existing.setCount += stats.setCount;
        } else {
          group.observations.set(workout.id, {
            workoutId: workout.id,
            title: workout.title,
            startAt: workout.startAt,
            dateKey,
            timezone: workout.timezone,
            bestReps: stats.bestReps,
            setCount: stats.setCount,
          });
        }
      }
    }
  }

  const result: RepeatLoadGroup[] = [];
  for (const group of groups.values()) {
    const observations = [...group.observations.values()].sort(
      (a, b) => a.startAt.localeCompare(b.startAt) || a.workoutId.localeCompare(b.workoutId),
    );
    const n = observations.length;
    const status = sampleTier(n);
    const hasComparison = status !== "insufficient";
    const earliest = hasComparison ? observations[0] : null;
    const latest = hasComparison ? observations[n - 1] : null;
    const repChange = earliest && latest ? latest.bestReps - earliest.bestReps : null;
    const percentChange =
      earliest && repChange !== null && earliest.bestReps > 0
        ? (repChange / earliest.bestReps) * 100
        : null;
    result.push({
      key: group.key,
      exerciseKey: group.exerciseKey,
      exerciseId: group.exerciseId,
      exerciseName: group.snapshot.name,
      snapshot: group.snapshot,
      loadKg: group.loadKg,
      observations,
      n,
      status,
      statusLabel: sampleTierLabel(status),
      earliest,
      latest,
      repChange,
      percentChange,
    });
  }

  result.sort(
    (a, b) =>
      a.exerciseName.localeCompare(b.exerciseName) ||
      b.loadKg - a.loadKg ||
      a.key.localeCompare(b.key),
  );

  return { groups: result, caveats: REPEAT_LOAD_CAVEATS };
}

/* -------------------------------------------------------------------------- */
/* Traceable, deterministic insights                                          */
/* -------------------------------------------------------------------------- */

export type InsightKind = "consistency" | "duration" | "strength" | "context";

export interface InsightEvidence {
  workoutId: string;
  title: string;
  startAt: string;
  dateKey: string;
  timezone: string;
  detail?: string;
}

export interface Insight {
  id: string;
  kind: InsightKind;
  title: string;
  statement: string;
  status: SampleTier;
  statusLabel: string;
  /** Number of completed sessions contributing to this insight (one observation per workout). */
  sampleSize: number;
  caveat: string;
  evidence: InsightEvidence[];
  evidenceCount: number;
}

export interface InsightOptions {
  timezone: string;
  now?: Date;
  units?: "kg" | "lb";
}

const CONTEXT_INSIGHT_FACTORS: FactorId[] = ["sleep_hours", "caffeine", "energy"];

function evidenceFromWorkout(
  workout: AnalyticsWorkout,
  detail?: string,
): InsightEvidence {
  return {
    workoutId: workout.id,
    title: workout.title,
    startAt: workout.startAt,
    dateKey: localDateKey(workout.startAt, workout.timezone),
    timezone: workout.timezone,
    ...(detail ? { detail } : {}),
  };
}

function consistencyInsight(
  workouts: AnalyticsWorkout[],
  options: { timezone: string; now: Date },
): Insight {
  const consistency = buildTrainingConsistency(workouts, options.timezone, {
    now: options.now,
    windowWeeks: 4,
  });
  const completed = sortedCompletedNewestFirst(workouts);
  const evidence = completed.map((workout) => evidenceFromWorkout(workout));
  const n = consistency.totalSessions;
  const status = consistency.status;
  const statement =
    n === 0
      ? "No completed sessions on record yet. Consistency descriptions appear after you finish workouts."
      : n < SAMPLE_TIER_MINIMUMS.exploratory
        ? `Only ${n} completed session${n === 1 ? "" : "s"} on record so far — at least 3 are needed to describe a consistent weekly pattern.`
        : `${n} completed session${n === 1 ? "" : "s"} on record across ${consistency.activeWeeks} active week${consistency.activeWeeks === 1 ? "" : "s"} (Monday–Sunday). In the last ${consistency.windowWeeks} weeks: ${consistency.windowSessions} session${consistency.windowSessions === 1 ? "" : "s"} in ${consistency.windowActiveWeeks} active week${consistency.windowActiveWeeks === 1 ? "" : "s"}. Current active-week streak: ${consistency.currentStreakWeeks} week${consistency.currentStreakWeeks === 1 ? "" : "s"}; longest active-week streak: ${consistency.longestStreakWeeks} week${consistency.longestStreakWeeks === 1 ? "" : "s"}.`;

  return {
    id: "consistency",
    kind: "consistency",
    title: "Training consistency",
    statement,
    status,
    statusLabel: sampleTierLabel(status),
    sampleSize: n,
    caveat:
      "Weeks run Monday through Sunday in the timezone captured on each session. Only completed workouts count; there is no composite score or prediction.",
    evidence,
    evidenceCount: evidence.length,
  };
}

function durationInsight(
  workouts: AnalyticsWorkout[],
): Insight {
  const trend = buildSessionDurationTrend(workouts);
  const n = trend.n;
  const evidence = trend.points
    .slice()
    .sort((a, b) => b.startAt.localeCompare(a.startAt) || a.workoutId.localeCompare(b.workoutId))
    .map((point) => ({
      workoutId: point.workoutId,
      title: point.title,
      startAt: point.startAt,
      dateKey: point.dateKey,
      timezone: point.timezone,
      detail: formatDurationText(point.durationSeconds),
    }));
  const statement =
    n === 0
      ? "No completed sessions with recorded start and end times yet."
      : n < SAMPLE_TIER_MINIMUMS.exploratory ||
          trend.medianSeconds === null ||
          trend.shortestSeconds === null ||
          trend.longestSeconds === null
        ? `Only ${n} completed session${n === 1 ? "" : "s"} with a duration so far — at least 3 are needed before summarizing a typical session length.`
        : `Median completed session duration is ${formatDurationText(trend.medianSeconds)} (shortest ${formatDurationText(trend.shortestSeconds)}, longest ${formatDurationText(trend.longestSeconds)}) across n = ${n} sessions.`;

  return {
    id: "duration",
    kind: "duration",
    title: "Session duration",
    statement,
    status: trend.status,
    statusLabel: trend.statusLabel,
    sampleSize: n,
    caveat:
      "Measured between the session's recorded start and end timestamps (including rest) and rounded to the nearest minute. Early and late sessions can differ for many reasons; this is descriptive only.",
    evidence,
    evidenceCount: evidence.length,
  };
}

function strengthInsight(
  workouts: AnalyticsWorkout[],
  units: "kg" | "lb",
): Insight | null {
  const completed = completedWorkouts(workouts);
  if (completed.length === 0) return null;

  let bestKey: string | null = null;
  let bestName = "";
  let bestN = -1;
  // listExerciseRefs is alphabetical, so ties keep the first name deterministically.
  for (const ref of listExerciseRefs(workouts)) {
    const progress = buildExerciseProgress(workouts, ref.key);
    const n = (progress?.points ?? []).filter((point) => point.e1rm !== null).length;
    if (n === 0) continue;
    if (n > bestN) {
      bestKey = ref.key;
      bestName = ref.name;
      bestN = n;
    }
  }
  if (bestKey === null) return null;

  const progress = buildExerciseProgress(workouts, bestKey);
  if (!progress) return null;
  const observations = progress.points
    .filter((point) => point.e1rm !== null)
    .map((point) => ({
      workoutId: point.workoutId,
      title: point.title,
      startAt: point.date,
      dateKey: point.dateKey,
      timezone: point.timezone,
      value: point.e1rm as number,
    }))
    .sort((a, b) => a.startAt.localeCompare(b.startAt) || a.workoutId.localeCompare(b.workoutId));
  const n = observations.length;
  const status = sampleTier(n);
  const earliest = observations[0];
  const latest = observations[n - 1];

  const evidence: InsightEvidence[] = observations
    .slice()
    .reverse()
    .map((observation) => {
      const marker =
        observation.workoutId === latest.workoutId
          ? " · latest"
          : observation.workoutId === earliest.workoutId
            ? " · earliest"
            : "";
      return {
        workoutId: observation.workoutId,
        title: observation.title,
        startAt: observation.startAt,
        dateKey: observation.dateKey,
        timezone: observation.timezone,
        detail: `${formatWeight(observation.value, units)} estimated 1RM${marker}`,
      };
    });

  let statement: string;
  if (n < SAMPLE_TIER_MINIMUMS.exploratory) {
    statement = `Only ${n} session${n === 1 ? "" : "s"} with an estimated 1RM for ${bestName} so far — at least 3 comparable sessions are needed to describe a change.`;
  } else {
    const deltaKg = latest.value - earliest.value;
    const deltaDisplay = displayWeight(deltaKg, units);
    const percent = earliest.value !== 0 ? (deltaKg / earliest.value) * 100 : null;
    const percentText =
      percent === null ? "" : `, ${signedNumber(percent, 1)}%`;
    statement = `Estimated 1RM for ${bestName} was ${formatWeight(latest.value, units)} in the latest session vs ${formatWeight(earliest.value, units)} in the earliest of n = ${n} comparable sessions (${signedNumber(deltaDisplay, 1)} ${units}${percentText}).`;
  }

  return {
    id: `strength:${bestKey}`,
    kind: "strength",
    title: `Strength trend · ${bestName}`,
    statement,
    status,
    statusLabel: sampleTierLabel(status),
    sampleSize: n,
    caveat:
      "Estimated 1RM uses the Epley formula on completed working sets of 1–10 reps (1 rep = recorded load); it is an estimate, not a measured max. Comparing the earliest and latest sessions is descriptive and not a prediction.",
    evidence,
    evidenceCount: evidence.length,
  };
}

function contextInsight(
  workouts: AnalyticsWorkout[],
  exerciseKey: string,
  exerciseName: string,
  factorId: FactorId,
  units: "kg" | "lb",
): Insight | null {
  const explorer = buildContextExplorer(workouts, { exerciseKey, factorId });
  if (!explorer.supported || !explorer.exerciseFound || !explorer.outcome) return null;
  const [groupA, groupB] = explorer.groups;
  const knownCount = groupA.n + groupB.n;
  if (knownCount === 0) return null;

  const status = tierFromExplorerStatus(explorer.status);
  const outcome = explorer.outcome;
  const groupedRows = explorer.rows.filter(
    (row): row is ExplorerRow & { group: 0 | 1 } => row.group !== null,
  );
  const evidence: InsightEvidence[] = groupedRows
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date) || a.workoutId.localeCompare(b.workoutId))
    .map((row) => ({
      workoutId: row.workoutId,
      title: row.title,
      startAt: row.date,
      dateKey: row.dateKey,
      timezone: row.timezone,
      detail: `${row.groupLabel} · ${formatOutcomeValue(row.value, outcome.unit, units)} ${shortOutcomeName(outcome)}`,
    }));

  const missingText =
    explorer.missingContext > 0
      ? ` ${explorer.missingContext} session${explorer.missingContext === 1 ? "" : "s"} with an unknown or missing ${explorer.factor.label.toLowerCase()} value stay outside both groups.`
      : "";

  let statement: string;
  if (status === "insufficient") {
    statement = `For ${exerciseName}, ${groupA.label} (n = ${groupA.n}) vs ${groupB.label} (n = ${groupB.n}) on ${outcome.label.toLowerCase()} has fewer than 3 observations in at least one group, so no difference is shown.${missingText}`;
  } else {
    const diffText =
      explorer.difference === null
        ? ""
        : `, a difference of ${formatOutcomeDifference(explorer.difference, outcome.unit, units)}`;
    const percentText =
      explorer.differencePercent === null
        ? ""
        : ` (${signedNumber(explorer.differencePercent, 1)}% vs ${groupB.label})`;
    statement = `Across ${knownCount} session${knownCount === 1 ? "" : "s"} with a known ${explorer.factor.label.toLowerCase()} value, median ${outcome.label.toLowerCase()} for ${exerciseName} was ${formatOutcomeValue(groupA.median ?? 0, outcome.unit, units)} with ${groupA.label} (n = ${groupA.n}) vs ${formatOutcomeValue(groupB.median ?? 0, outcome.unit, units)} with ${groupB.label} (n = ${groupB.n})${diffText}${percentText}. This is an observational association in your logs, not evidence of cause and effect.${missingText}`;
  }

  return {
    id: `context:${exerciseKey}:${factorId}`,
    kind: "context",
    title: `${explorer.factor.label} & ${exerciseName}`,
    statement,
    status,
    statusLabel: sampleTierLabel(status),
    sampleSize: knownCount,
    caveat:
      "Each completed workout contributes at most one observation per exercise; working sets only (warm-up, drop, failure and incomplete sets excluded). Missing values stay unknown. This is a descriptive association, never proof of cause and effect.",
    evidence,
    evidenceCount: evidence.length,
  };
}

function shortOutcomeName(outcome: OutcomeDefinition): string {
  if (outcome.id === "e1rm") return "e1RM";
  return outcome.label;
}

/**
 * Deterministic, traceable insights derived only from completed workouts and
 * their optional check-ins. Every insight carries its sample size, tier label,
 * caveat and linked evidence; nothing here predicts performance, assigns a
 * score, or claims causation.
 */
export function buildInsights(
  workouts: AnalyticsWorkout[],
  options: InsightOptions,
): Insight[] {
  const now = options.now ?? new Date();
  const units = options.units ?? "kg";
  const insights: Insight[] = [consistencyInsight(workouts, { timezone: options.timezone, now })];
  insights.push(durationInsight(workouts));

  const strength = strengthInsight(workouts, units);
  if (strength) insights.push(strength);

  // Choose the exercise with the most completed sessions for context summaries.
  const refs = listExerciseRefs(workouts);
  const withCounts = refs.map((ref) => ({
    ref,
    count: completedWorkouts(workouts).filter((workout) =>
      workout.exercises.some((exercise) => exerciseComparableKey(exercise) === ref.key),
    ).length,
  }));
  const primary = withCounts.sort(
    (a, b) =>
      b.count - a.count ||
      a.ref.name.localeCompare(b.ref.name) ||
      a.ref.key.localeCompare(b.ref.key),
  )[0];

  if (primary) {
    for (const factorId of CONTEXT_INSIGHT_FACTORS) {
      const insight = contextInsight(
        workouts,
        primary.ref.key,
        primary.ref.name,
        factorId,
        units,
      );
      if (insight) insights.push(insight);
    }
  }

  return insights;
}
