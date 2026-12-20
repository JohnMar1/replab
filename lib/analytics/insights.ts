import type { ExerciseSnapshot, Units } from "../types";
import { formatNumber, fromKg } from "../utils";
import { buildContextExplorer, contextFactors, type FactorId } from "./context";
import { localDateKey, startOfWeekMonday } from "./dates";
import {
  buildExerciseProgress,
  completedWorkouts,
  exerciseComparableKey,
  isWorkingSet,
  listExerciseRefs,
  median,
  summarizeSession,
  weeklyFrequency,
  type WeeklyFrequencyPoint,
} from "./engine";
import {
  normalizeProgressRange,
  progressRangeLabel,
  progressRangeStart,
  type ProgressRange,
} from "./ranges";
import type { AnalyticsWorkout } from "./types";

/* -------------------------------------------------------------------------- */
/* Sample-size tiers and definitions                                          */
/* -------------------------------------------------------------------------- */

export type SampleTier = "insufficient" | "exploratory" | "descriptive";

export const SAMPLE_TIER_DEFINITIONS: Record<SampleTier, string> = {
  insufficient: "Fewer than 3 observations — insufficient to summarize a pattern.",
  exploratory: "3 to 7 observations — exploratory, directional only.",
  descriptive: "8 or more observations — descriptive summary of recorded sessions.",
};

export const SAMPLE_TIER_LABELS: Record<SampleTier, string> = {
  insufficient: "Insufficient observations",
  exploratory: "Exploratory",
  descriptive: "Descriptive",
};

/** Deterministic sample-size gate shared by every M9 analysis. */
export function sampleTier(n: number): SampleTier {
  if (n < 3) return "insufficient";
  if (n < 8) return "exploratory";
  return "descriptive";
}

export function sampleTierLabel(tier: SampleTier): string {
  return SAMPLE_TIER_LABELS[tier];
}

/* -------------------------------------------------------------------------- */
/* Shared formatting helpers                                                  */
/* -------------------------------------------------------------------------- */

export function describeSeconds(seconds: number): string {
  const rounded = Math.max(0, Math.round(seconds));
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  if (hours > 0) return `${hours} h ${String(minutes).padStart(2, "0")} min`;
  if (minutes > 0) return `${minutes} min ${String(secs).padStart(2, "0")} s`;
  return `${secs} s`;
}

export function formatKg(value: number, units: Units = "kg"): string {
  const display = fromKg(value, units);
  const rounded = Math.round(display * 10) / 10;
  return `${formatNumber(rounded, 1)} ${units}`;
}

/* -------------------------------------------------------------------------- */
/* Session duration trend                                                     */
/* -------------------------------------------------------------------------- */

export interface DurationTrendPoint {
  workoutId: string;
  title: string;
  date: string;
  dateKey: string;
  timezone: string;
  durationSeconds: number;
}

export interface DurationTrendResult {
  range: ProgressRange;
  rangeLabel: string;
  points: DurationTrendPoint[];
  count: number;
  tier: SampleTier;
  tierLabel: string;
  medianSeconds: number | null;
  shortestSeconds: number | null;
  longestSeconds: number | null;
  excludedAbandoned: number;
  excludedMissingDuration: number;
  caveats: string[];
}

/**
 * Per-session duration for completed workouts only, filtered by the shared
 * progress range. Abandoned workouts are never included. Missing end times are
 * counted as unknown and skipped rather than treated as a zero-second session.
 */
export function buildDurationTrend(
  workouts: AnalyticsWorkout[],
  options: { range?: ProgressRange | string | null; now?: Date } = {},
): DurationTrendResult {
  const range = normalizeProgressRange(options.range ?? "all");
  const now = options.now ?? new Date();
  const since = progressRangeStart(range, now);
  const sinceMs = since ? since.getTime() : null;
  const inRange = (workout: AnalyticsWorkout) =>
    sinceMs === null || new Date(workout.startAt).getTime() >= sinceMs;

  const completed = completedWorkouts(workouts)
    .filter(inRange)
    .slice()
    .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());

  const points: DurationTrendPoint[] = [];
  let excludedMissingDuration = 0;

  for (const workout of completed) {
    const durationSeconds = summarizeSession(workout).durationSeconds;
    if (durationSeconds === null || !Number.isFinite(durationSeconds)) {
      excludedMissingDuration += 1;
      continue;
    }
    points.push({
      workoutId: workout.id,
      title: workout.title,
      date: workout.startAt,
      dateKey: localDateKey(workout.startAt, workout.timezone),
      timezone: workout.timezone,
      durationSeconds,
    });
  }

  const excludedAbandoned = workouts.filter(
    (workout) => workout.status === "abandoned" && inRange(workout),
  ).length;
  const durations = points.map((point) => point.durationSeconds);
  const count = points.length;

  return {
    range,
    rangeLabel: progressRangeLabel(range),
    points,
    count,
    tier: sampleTier(count),
    tierLabel: sampleTierLabel(sampleTier(count)),
    medianSeconds: median(durations),
    shortestSeconds: count > 0 ? Math.min(...durations) : null,
    longestSeconds: count > 0 ? Math.max(...durations) : null,
    excludedAbandoned,
    excludedMissingDuration,
    caveats: [
      "Only completed workouts with a recorded start and finish are included; abandoned sessions are excluded.",
      "Duration is elapsed time between session start and finish, including rest and pauses that were recorded.",
      "Small samples are labelled and are not generalized beyond the recorded sessions.",
    ],
  };
}

/* -------------------------------------------------------------------------- */
/* Training consistency                                                       */
/* -------------------------------------------------------------------------- */

export interface TrainingConsistencyResult {
  weeks: number;
  timezone: string;
  weekly: WeeklyFrequencyPoint[];
  totalSessions: number;
  activeWeeks: number;
  currentStreakWeeks: number;
  longestStreakWeeks: number;
  averageSessionsPerActiveWeek: number | null;
  tier: SampleTier;
  tierLabel: string;
  definitions: string[];
  caveats: string[];
}

/**
 * Explicit training-consistency summary: weekly frequency, active weeks,
 * current streak and longest streak in the window's Monday-based weeks. There
 * is deliberately no composite readiness or performance score.
 */
export function buildTrainingConsistency(
  workouts: AnalyticsWorkout[],
  options: { timezone: string; weeks?: number; now?: Date },
): TrainingConsistencyResult {
  const weeks = Math.max(1, Math.round(options.weeks ?? 12));
  const now = options.now ?? new Date();
  const timezone = options.timezone || "UTC";
  const weekly = weeklyFrequency(workouts, timezone, { weeks, now });
  const totalSessions = weekly.reduce((sum, point) => sum + point.count, 0);
  const activeWeeks = weekly.filter((point) => point.count > 0).length;

  let longestStreakWeeks = 0;
  let runningStreak = 0;
  for (const point of weekly) {
    if (point.count > 0) {
      runningStreak += 1;
      longestStreakWeeks = Math.max(longestStreakWeeks, runningStreak);
    } else {
      runningStreak = 0;
    }
  }

  let currentStreakWeeks = 0;
  for (let index = weekly.length - 1; index >= 0; index -= 1) {
    if (weekly[index].count > 0) currentStreakWeeks += 1;
    else break;
  }

  const completedCount = completedWorkouts(workouts).length;
  const tier = sampleTier(completedCount);

  return {
    weeks,
    timezone,
    weekly,
    totalSessions,
    activeWeeks,
    currentStreakWeeks,
    longestStreakWeeks,
    averageSessionsPerActiveWeek:
      activeWeeks > 0 ? Math.round((totalSessions / activeWeeks) * 10) / 10 : null,
    tier,
    tierLabel: sampleTierLabel(tier),
    definitions: [
      "A week is Monday through Sunday in your saved timezone.",
      `The window shows the last ${weeks} calendar week${weeks === 1 ? "" : "s"}, ending with the current week.`,
      "An active week has at least one completed workout. Abandoned sessions do not count.",
      "Current streak is consecutive active weeks ending with the current week; an inactive current week resets it to 0.",
      "Longest streak is the longest run of consecutive active weeks inside this window.",
    ],
    caveats: [
      "Consistency is a count of completed sessions, not a readiness, recovery or performance score.",
      "Life constraints and travel can make a lower-frequency week intentional; counts describe the log only.",
    ],
  };
}

/* -------------------------------------------------------------------------- */
/* Repeat-load rep performance                                                */
/* -------------------------------------------------------------------------- */

const WEIGHTED_REP_METRICS = new Set(["load", "weighted_bodyweight", "assisted_bodyweight"]);

function isComparableWeightedSnapshot(snapshot: Pick<ExerciseSnapshot, "metric" | "convention">): boolean {
  if (!WEIGHTED_REP_METRICS.has(snapshot.metric)) return false;
  // Unknown load conventions are not compared automatically with other records.
  return snapshot.convention !== null && snapshot.convention !== undefined;
}

export interface RepeatLoadSessionObservation {
  workoutId: string;
  title: string;
  date: string;
  dateKey: string;
  timezone: string;
  bestReps: number;
  workingSetCount: number;
}

export interface RepeatLoadGroup {
  key: string;
  exerciseKey: string;
  exerciseId: string | null;
  name: string;
  snapshot: ExerciseSnapshot;
  loadKg: number;
  sessionCount: number;
  observations: RepeatLoadSessionObservation[];
  tier: SampleTier;
  tierLabel: string;
  earliest: RepeatLoadSessionObservation | null;
  latest: RepeatLoadSessionObservation | null;
  comparison: {
    earliestReps: number;
    latestReps: number;
    changeReps: number;
    changePercent: number | null;
  } | null;
  caveat: string;
}

export interface RepeatLoadResult {
  exerciseKey: string | null;
  groups: RepeatLoadGroup[];
  definitions: string[];
  caveat: string;
}

function repeatLoadTierCaveat(tier: SampleTier, loadKg: number, units: Units): string {
  if (tier === "insufficient") {
    return `Fewer than 3 sessions at ${formatKg(loadKg, units)} — no latest-vs-earliest comparison is shown.`;
  }
  if (tier === "exploratory") {
    return `Only 3 to 7 sessions at ${formatKg(loadKg, units)} — exploratory; treat rep changes as directional.`;
  }
  return `8 or more sessions at ${formatKg(loadKg, units)} — descriptive summary of recorded sessions, not a guarantee.`;
}

/**
 * Group completed normal working sets from comparable weighted exercises by
 * exact recorded load, then summarize each session's best reps at that load.
 * The latest-vs-earliest comparison is withheld until at least 3 sessions
 * exist at that exact load.
 */
export function buildRepeatLoadRepPerformance(
  workouts: AnalyticsWorkout[],
  options: { exerciseKey?: string | null; since?: Date | null; units?: Units } = {},
): RepeatLoadResult {
  const units = options.units ?? "kg";
  const sinceMs = options.since ? options.since.getTime() : null;
  const completed = completedWorkouts(workouts)
    .filter(
      (workout) =>
        sinceMs === null || new Date(workout.startAt).getTime() >= sinceMs,
    )
    .slice()
    .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());

  type PendingGroup = {
    key: string;
    exerciseKey: string;
    exerciseId: string | null;
    snapshot: ExerciseSnapshot;
    loadKg: number;
    sessions: Map<string, RepeatLoadSessionObservation>;
  };

  const groups = new Map<string, PendingGroup>();

  for (const workout of completed) {
    // Collect eligible working sets per exercise key in this workout so
    // duplicate entries for the same exercise combine into one observation.
    const byExercise = new Map<
      string,
      { snapshot: ExerciseSnapshot; exerciseId: string | null; sets: { loadKg: number; reps: number }[] }
    >();

    for (const exercise of workout.exercises) {
      const exerciseKey = exerciseComparableKey(exercise);
      if (options.exerciseKey && exerciseKey !== options.exerciseKey) continue;
      if (!isComparableWeightedSnapshot(exercise.snapshot)) continue;

      const eligible = exercise.sets.filter(
        (set) =>
          isWorkingSet(set) &&
          set.actualLoadKg !== null &&
          Number.isFinite(set.actualLoadKg) &&
          set.actualReps !== null &&
          set.actualReps > 0,
      );
      if (eligible.length === 0) continue;

      const existing = byExercise.get(exerciseKey);
      if (existing) {
        for (const set of eligible) {
          existing.sets.push({ loadKg: set.actualLoadKg as number, reps: set.actualReps as number });
        }
      } else {
        byExercise.set(exerciseKey, {
          snapshot: exercise.snapshot,
          exerciseId: exercise.exerciseId,
          sets: eligible.map((set) => ({
            loadKg: set.actualLoadKg as number,
            reps: set.actualReps as number,
          })),
        });
      }
    }

    for (const [exerciseKey, entry] of byExercise) {
      const byLoad = new Map<number, { bestReps: number; count: number }>();
      for (const set of entry.sets) {
        const current = byLoad.get(set.loadKg);
        if (current) {
          current.count += 1;
          current.bestReps = Math.max(current.bestReps, set.reps);
        } else {
          byLoad.set(set.loadKg, { bestReps: set.reps, count: 1 });
        }
      }

      for (const [loadKg, summary] of byLoad) {
        const key = `${exerciseKey}|${loadKg}`;
        let group = groups.get(key);
        if (!group) {
          group = {
            key,
            exerciseKey,
            exerciseId: entry.exerciseId,
            snapshot: entry.snapshot,
            loadKg,
            sessions: new Map(),
          };
          groups.set(key, group);
        }
        group.sessions.set(workout.id, {
          workoutId: workout.id,
          title: workout.title,
          date: workout.startAt,
          dateKey: localDateKey(workout.startAt, workout.timezone),
          timezone: workout.timezone,
          bestReps: summary.bestReps,
          workingSetCount: summary.count,
        });
      }
    }
  }

  const result: RepeatLoadGroup[] = [];
  for (const group of groups.values()) {
    const observations = [...group.sessions.values()].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
    );
    const sessionCount = observations.length;
    const tier = sampleTier(sessionCount);
    const earliest = observations[0] ?? null;
    const latest = observations[sessionCount - 1] ?? null;
    const comparison =
      sessionCount >= 3 && earliest && latest
        ? {
            earliestReps: earliest.bestReps,
            latestReps: latest.bestReps,
            changeReps: latest.bestReps - earliest.bestReps,
            changePercent:
              earliest.bestReps > 0
                ? Math.round(((latest.bestReps - earliest.bestReps) / earliest.bestReps) * 1000) / 10
                : null,
          }
        : null;

    result.push({
      key: group.key,
      exerciseKey: group.exerciseKey,
      exerciseId: group.exerciseId,
      name: group.snapshot.name,
      snapshot: group.snapshot,
      loadKg: group.loadKg,
      sessionCount,
      observations,
      tier,
      tierLabel: sampleTierLabel(tier),
      earliest,
      latest,
      comparison,
      caveat: repeatLoadTierCaveat(tier, group.loadKg, units),
    });
  }

  result.sort(
    (a, b) =>
      a.name.localeCompare(b.name) ||
      a.loadKg - b.loadKg ||
      a.exerciseKey.localeCompare(b.exerciseKey),
  );

  return {
    exerciseKey: options.exerciseKey ?? null,
    groups: result,
    definitions: [
      "Includes completed normal working sets from weighted exercises with a recorded load convention.",
      "Warm-up, drop, failure and incomplete sets are excluded.",
      "Loads are grouped by exact recorded kg; different loads are never merged or interpolated.",
      "Best reps per session is the highest completed working-set rep count at that exact load.",
      "Latest vs earliest is shown only when at least 3 sessions exist at that load.",
    ],
    caveat:
      "Reps at the same load are descriptive observations from your own log; warm-ups, fatigue and exercise order can all differ between sessions.",
  };
}

/* -------------------------------------------------------------------------- */
/* Traceable personalized insights                                            */
/* -------------------------------------------------------------------------- */

export type InsightKind = "consistency" | "duration" | "e1rm_change" | "context_factor";

export interface InsightEvidence {
  workoutId: string;
  title: string;
  date: string;
  dateKey: string;
  timezone: string;
  detail: string;
}

export interface Insight {
  id: string;
  kind: InsightKind;
  title: string;
  summary: string;
  tier: SampleTier;
  statusLabel: string;
  sampleSize: number;
  definitions: string[];
  caveats: string[];
  evidence: InsightEvidence[];
}

export interface InsightOptions {
  timezone?: string;
  now?: Date;
  range?: ProgressRange | string | null;
  weeks?: number;
  exerciseKey?: string | null;
  contextFactorId?: FactorId | null;
  units?: Units;
}

function evidenceFromWorkout(workout: AnalyticsWorkout, detail: string): InsightEvidence {
  return {
    workoutId: workout.id,
    title: workout.title,
    date: workout.startAt,
    dateKey: localDateKey(workout.startAt, workout.timezone),
    timezone: workout.timezone,
    detail,
  };
}

interface SelectedExercise {
  key: string;
  name: string;
  sessionCount: number;
}

function pickExerciseWithE1rm(
  workouts: AnalyticsWorkout[],
  requestedKey: string | null,
): SelectedExercise | null {
  const refs = listExerciseRefs(workouts);
  const candidates = requestedKey ? refs.filter((ref) => ref.key === requestedKey) : refs;
  let best: SelectedExercise | null = null;
  for (const ref of candidates) {
    const progress = buildExerciseProgress(workouts, ref.key);
    if (!progress || progress.e1rmUnsupportedReason !== null) continue;
    const supportedPoints = progress.points.filter((point) => point.e1rm !== null);
    if (supportedPoints.length === 0) continue;
    if (
      !best ||
      supportedPoints.length > best.sessionCount ||
      (supportedPoints.length === best.sessionCount && ref.name.localeCompare(best.name) < 0)
    ) {
      best = { key: ref.key, name: ref.name, sessionCount: supportedPoints.length };
    }
  }
  return best;
}

function pickAnyExercise(
  workouts: AnalyticsWorkout[],
  requestedKey: string | null,
): SelectedExercise | null {
  const refs = listExerciseRefs(workouts);
  const candidates = requestedKey ? refs.filter((ref) => ref.key === requestedKey) : refs;
  const chosen = candidates
    .slice()
    .sort((a, b) => b.workoutCount - a.workoutCount || a.name.localeCompare(b.name))[0];
  return chosen ? { key: chosen.key, name: chosen.name, sessionCount: chosen.workoutCount } : null;
}

function buildConsistencyInsight(
  workouts: AnalyticsWorkout[],
  options: { timezone: string; now: Date; weeks: number },
): Insight {
  const consistency = buildTrainingConsistency(workouts, {
    timezone: options.timezone,
    weeks: options.weeks,
    now: options.now,
  });
  const weekStarts = new Set(consistency.weekly.map((point) => point.weekStart));
  const completed = completedWorkouts(workouts)
    .slice()
    .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());
  const evidence = completed
    .filter((workout) => {
      const weekStart = startOfWeekMonday(localDateKey(workout.startAt, workout.timezone));
      return weekStarts.has(weekStart);
    })
    .map((workout) => {
      const weekStart = startOfWeekMonday(localDateKey(workout.startAt, workout.timezone));
      return evidenceFromWorkout(workout, `Completed session counted in week of ${weekStart}`);
    });

  const tier = sampleTier(consistency.totalSessions);
  const summary =
    consistency.totalSessions === 0
      ? `No completed sessions in the last ${consistency.weeks} weeks.`
      : `${consistency.activeWeeks} of ${consistency.weeks} weeks active with ${consistency.totalSessions} completed session${consistency.totalSessions === 1 ? "" : "s"} · current streak ${consistency.currentStreakWeeks} week${consistency.currentStreakWeeks === 1 ? "" : "s"} · longest streak ${consistency.longestStreakWeeks} week${consistency.longestStreakWeeks === 1 ? "" : "s"}.`;

  return {
    id: "consistency",
    kind: "consistency",
    title: "Training consistency",
    summary,
    tier,
    statusLabel: sampleTierLabel(tier),
    sampleSize: consistency.totalSessions,
    definitions: consistency.definitions,
    caveats: consistency.caveats,
    evidence,
  };
}

function buildDurationInsight(
  workouts: AnalyticsWorkout[],
  options: { now: Date; range: ProgressRange },
): Insight {
  const trend = buildDurationTrend(workouts, { range: options.range, now: options.now });
  const latest = trend.points[trend.points.length - 1] ?? null;
  const summaryParts: string[] = [];
  if (trend.count === 0) {
    summaryParts.push(`No completed sessions with a recorded duration in ${trend.rangeLabel.toLowerCase()}.`);
  } else {
    summaryParts.push(
      `${trend.count} completed session${trend.count === 1 ? "" : "s"} in ${trend.rangeLabel.toLowerCase()}`,
    );
    if (trend.medianSeconds !== null) {
      summaryParts.push(`median ${describeSeconds(trend.medianSeconds)}`);
    }
    if (latest) {
      summaryParts.push(`latest ${describeSeconds(latest.durationSeconds)} on ${latest.dateKey}`);
    }
  }
  if (trend.excludedAbandoned > 0) {
    summaryParts.push(`${trend.excludedAbandoned} abandoned session${trend.excludedAbandoned === 1 ? "" : "s"} excluded`);
  }

  return {
    id: "duration",
    kind: "duration",
    title: "Session duration",
    summary: `${summaryParts.join(" · ")}.`,
    tier: trend.tier,
    statusLabel: trend.tierLabel,
    sampleSize: trend.count,
    definitions: [
      "Duration is finish time minus start time for a completed workout.",
      `Range filter: ${trend.rangeLabel}.`,
      "Abandoned sessions and sessions without a finish time are excluded.",
    ],
    caveats: trend.caveats,
    evidence: trend.points.map((point) => ({
      workoutId: point.workoutId,
      title: point.title,
      date: point.date,
      dateKey: point.dateKey,
      timezone: point.timezone,
      detail: `Duration ${describeSeconds(point.durationSeconds)}`,
    })),
  };
}

function formatOutcomeValue(value: number, unit: string, units: Units): string {
  if (unit === "kg") return formatKg(value, units);
  return `${Math.round(value * 10) / 10} ${unit}`;
}

function buildE1rmInsight(
  workouts: AnalyticsWorkout[],
  selected: SelectedExercise,
  options: { since: Date | null; units: Units },
): Insight | null {
  const progress = buildExerciseProgress(workouts, selected.key, { since: options.since });
  if (!progress || progress.e1rmUnsupportedReason !== null) return null;
  const points = progress.points.filter(
    (point): point is typeof point & { e1rm: number } => point.e1rm !== null,
  );
  if (points.length === 0) return null;

  const { units } = options;
  const tier = sampleTier(points.length);
  const earliest = points[0];
  const latest = points[points.length - 1];
  let summary: string;
  if (tier === "insufficient") {
    summary = `${progress.name}: ${points.length} session${points.length === 1 ? "" : "s"} with a supported estimated 1RM. Fewer than 3 observations - a change is not summarized yet.`;
  } else {
    const change = latest.e1rm - earliest.e1rm;
    const changeDisplay = Math.round(fromKg(change, units) * 10) / 10;
    const sign = changeDisplay > 0 ? "+" : "";
    summary = `${progress.name}: earliest estimated 1RM ${formatKg(earliest.e1rm, units)} → latest ${formatKg(latest.e1rm, units)} (${sign}${formatNumber(changeDisplay, 1)} ${units}) across ${points.length} sessions. Epley estimate from working sets, not a tested max.`;
  }

  return {
    id: `e1rm_change:${selected.key}`,
    kind: "e1rm_change",
    title: `Estimated 1RM change · ${progress.name}`,
    summary,
    tier,
    statusLabel: sampleTierLabel(tier),
    sampleSize: points.length,
    definitions: [
      "One observation per completed workout containing this comparable exercise.",
      "Best Epley estimated 1RM from completed normal working sets of 1–10 reps with a recorded load and convention.",
      "Warm-up, drop, failure and incomplete sets are excluded.",
    ],
    caveats: [
      "Estimated 1RM is a formula estimate, not a measured maximum.",
      "Session-to-session changes can reflect technique, fatigue, rest or logging differences and are not proof of cause and effect.",
    ],
    evidence: points.map((point) => ({
      workoutId: point.workoutId,
      title: point.title,
      date: point.date,
      dateKey: point.dateKey,
      timezone: point.timezone,
      detail: `Estimated 1RM ${formatKg(point.e1rm, units)} · ${point.workingSetCount} working set${point.workingSetCount === 1 ? "" : "s"}`,
    })),
  };
}

function buildContextInsight(
  workouts: AnalyticsWorkout[],
  selected: SelectedExercise,
  requestedFactor: FactorId | null,
  units: Units,
): Insight | null {
  const factors = requestedFactor
    ? contextFactors.filter((factor) => factor.id === requestedFactor)
    : contextFactors;

  let best:
    | {
        factorId: FactorId;
        explorer: ReturnType<typeof buildContextExplorer>;
        included: number;
        order: number;
      }
    | null = null;

  for (const [order, factor] of factors.entries()) {
    const explorer = buildContextExplorer(workouts, {
      exerciseKey: selected.key,
      factorId: factor.id,
    });
    if (!explorer.supported || !explorer.exerciseFound) continue;
    const included = explorer.groups[0].n + explorer.groups[1].n;
    if (included === 0) continue;
    if (
      !best ||
      included > best.included ||
      (included === best.included && order < best.order)
    ) {
      best = { factorId: factor.id, explorer, included, order };
    }
  }

  if (!best) return null;
  const { explorer } = best;
  const [groupA, groupB] = explorer.groups;
  const tier: SampleTier =
    explorer.status === "Descriptive comparison"
      ? "descriptive"
      : explorer.status === "Exploratory comparison"
        ? "exploratory"
        : "insufficient";

  const exerciseName = explorer.exerciseName ?? selected.name;
  const factorLabel = explorer.factor.label;
  const outcomeLabel = explorer.outcome?.label ?? "Outcome";
  let summary: string;
  if (explorer.difference !== null && explorer.outcome) {
    const sign = explorer.difference > 0 ? "+" : "";
    summary = `${exerciseName}: ${factorLabel} group "${groupA.label}" (n=${groupA.n}) vs "${groupB.label}" (n=${groupB.n}); median ${outcomeLabel} difference ${sign}${formatOutcomeValue(explorer.difference, explorer.outcome.unit, units)}. Descriptive association only - not proof of cause and effect.`;
  } else {
    summary = `${exerciseName}: ${factorLabel} group sizes are n=${groupA.n} for “${groupA.label}” and n=${groupB.n} for “${groupB.label}”. Fewer than 3 observations in at least one group — no difference is shown.`;
  }
  if (explorer.missingContext > 0) {
    summary += ` ${explorer.missingContext} session${explorer.missingContext === 1 ? "" : "s"} had unknown or skipped context and stayed outside both groups.`;
  }

  const evidence = explorer.rows
    .filter((row) => row.group !== null)
    .map((row) => ({
      workoutId: row.workoutId,
      title: row.title,
      date: row.date,
      dateKey: row.dateKey,
      timezone: row.timezone,
      detail: `${outcomeLabel} ${formatOutcomeValue(row.value, explorer.outcome?.unit ?? "", units)} · ${factorLabel}: ${row.groupLabel} · ${row.workingSetCountUsed} working set${row.workingSetCountUsed === 1 ? "" : "s"}`,
    }));

  return {
    id: `context_factor:${selected.key}:${best.factorId}`,
    kind: "context_factor",
    title: `Context comparison · ${factorLabel} (${exerciseName})`,
    summary,
    tier,
    statusLabel: sampleTierLabel(tier),
    sampleSize: best.included,
    definitions: [
      `Factor groups: “${explorer.factor.groups[0]}” vs “${explorer.factor.groups[1]}”.`,
      `Outcome: ${outcomeLabel}${explorer.outcome ? ` — ${explorer.outcome.description}` : ""}`,
      "Each completed workout contributes at most one observation per exercise; missing context is never treated as zero or a default group.",
    ],
    caveats: explorer.caveats,
    evidence,
  };
}

/**
 * Deterministic, traceable insights built from completed workouts only. Each
 * insight carries its sample size, sample tier label, caveats, definitions and
 * evidence workout references. There are no causal claims, predictions or
 * composite readiness scores.
 */
export function buildInsights(
  workouts: AnalyticsWorkout[],
  options: InsightOptions = {},
): Insight[] {
  const completed = completedWorkouts(workouts);
  if (completed.length === 0) return [];

  const timezone = options.timezone || completed[completed.length - 1]?.timezone || "UTC";
  const now = options.now ?? new Date();
  const weeks = Math.max(1, options.weeks ?? 12);
  const range = normalizeProgressRange(options.range ?? "all");
  const rangeStart = progressRangeStart(range, now);
  const units = options.units ?? "kg";
  const requestedExercise = options.exerciseKey ?? null;

  const insights: Insight[] = [];
  insights.push(buildConsistencyInsight(workouts, { timezone, now, weeks }));
  insights.push(buildDurationInsight(workouts, { now, range }));

  const e1rmExercise = pickExerciseWithE1rm(workouts, requestedExercise);
  if (e1rmExercise) {
    const e1rmInsight = buildE1rmInsight(workouts, e1rmExercise, { since: rangeStart, units });
    if (e1rmInsight) insights.push(e1rmInsight);
  }

  const contextExercise =
    e1rmExercise ?? pickAnyExercise(workouts, requestedExercise);
  if (contextExercise) {
    const contextInsight = buildContextInsight(
      workouts,
      contextExercise,
      options.contextFactorId ?? null,
      units,
    );
    if (contextInsight) insights.push(contextInsight);
  }

  return insights;
}
