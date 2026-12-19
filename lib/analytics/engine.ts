import type { ExerciseMetric, ExerciseSnapshot } from "../types";
// Reuse the original pure analytics helpers instead of duplicating the formulas.
import { estimateOneRepMax, quantile } from "./metrics.js";
import {
  addDaysToDateKey,
  localDateKey,
  startOfWeekMonday,
} from "./dates";
import type {
  AnalyticsExercise,
  AnalyticsSet,
  AnalyticsWorkout,
} from "./types";

/* -------------------------------------------------------------------------- */
/* Workout / exercise basics                                                  */
/* -------------------------------------------------------------------------- */

export function isCompletedWorkout(workout: AnalyticsWorkout): boolean {
  return workout.status === "completed" && workout.endAt !== null;
}

export function completedWorkouts(workouts: AnalyticsWorkout[]): AnalyticsWorkout[] {
  return workouts.filter(isCompletedWorkout);
}

/**
 * Stable comparison key. Exercise id alone is not enough: a changed metric or
 * load convention must never be silently mixed with earlier history.
 */
export function exerciseComparableKey(
  exercise: Pick<AnalyticsExercise, "exerciseId" | "snapshot">,
): string {
  const identity = exercise.exerciseId ?? `name:${exercise.snapshot.name}`;
  return `${identity}|${exercise.snapshot.metric}|${exercise.snapshot.convention ?? "unknown"}`;
}

export function isWorkingSet(set: AnalyticsSet): boolean {
  return set.completedAt !== null && set.setType === "normal";
}

export interface SetClassificationCounts {
  working: number;
  warmup: number;
  drop: number;
  failure: number;
  incomplete: number;
}

export function classifySetTypes(sets: AnalyticsSet[]): SetClassificationCounts {
  const counts: SetClassificationCounts = { working: 0, warmup: 0, drop: 0, failure: 0, incomplete: 0 };
  for (const set of sets) {
    if (set.completedAt === null) {
      counts.incomplete += 1;
      continue;
    }
    if (set.setType === "warmup") counts.warmup += 1;
    else if (set.setType === "drop") counts.drop += 1;
    else if (set.setType === "failure") counts.failure += 1;
    else counts.working += 1;
  }
  return counts;
}

/* -------------------------------------------------------------------------- */
/* Epley estimated 1RM and volume load                                        */
/* -------------------------------------------------------------------------- */

/** Estimated 1RM is computed for comparable weighted working sets only. */
export function e1rmUnsupportedReason(
  snapshot: Pick<ExerciseSnapshot, "metric" | "convention">,
): string | null {
  if (snapshot.metric !== "load") {
    return "Estimated 1RM is only computed for weight + reps exercises; this metric is reported without an e1RM.";
  }
  if (!snapshot.convention) {
    return "The load convention is unknown, so estimated 1RM cannot be compared automatically.";
  }
  return null;
}

/**
 * Epley estimate via the shared pure helper: completed normal working sets,
 * weight + reps with a recorded convention, 1–10 reps (1 rep = observed load).
 */
export function estimateE1rm(
  set: AnalyticsSet,
  snapshot: Pick<ExerciseSnapshot, "metric" | "convention">,
): number | null {
  if (!isWorkingSet(set)) return null;
  const legacySet = {
    type: set.setType,
    load: set.actualLoadKg,
    reps: set.actualReps,
    completedAt: set.completedAt,
  };
  const result = estimateOneRepMax(legacySet, {
    metric: snapshot.metric,
    convention: snapshot.convention,
  });
  return typeof result === "number" && Number.isFinite(result) ? result : null;
}

export function volumeUnsupportedReason(
  snapshot: Pick<ExerciseSnapshot, "metric" | "convention">,
): string | null {
  if (snapshot.metric !== "load") {
    return "Working-set volume load is only computed for weight + reps exercises.";
  }
  if (!snapshot.convention) {
    return "The load convention is unknown, so volume load is not compared automatically.";
  }
  return null;
}

/**
 * Working-set volume load (kg): sum of load × reps over completed normal sets.
 * Returns null when there is no eligible set (unknown), while an explicit
 * zero-load working set legitimately sums to zero.
 */
export function volumeLoadForSets(
  sets: AnalyticsSet[],
  snapshot: Pick<ExerciseSnapshot, "metric" | "convention">,
): number | null {
  if (volumeUnsupportedReason(snapshot) !== null) return null;
  const eligible = sets.filter(
    (set) =>
      isWorkingSet(set) &&
      set.actualLoadKg !== null &&
      set.actualReps !== null &&
      set.actualReps > 0,
  );
  if (eligible.length === 0) return null;
  return eligible.reduce((sum, set) => sum + (set.actualLoadKg ?? 0) * (set.actualReps ?? 0), 0);
}

/* -------------------------------------------------------------------------- */
/* Best working set                                                           */
/* -------------------------------------------------------------------------- */

export type BestSetValueKind = "load" | "reps" | "duration" | "distance";
export type MetricUnit = "kg" | "reps" | "seconds" | "m";

function hasBestSetMetrics(set: AnalyticsSet, metric: ExerciseMetric): boolean {
  switch (metric) {
    case "load":
    case "weighted_bodyweight":
    case "assisted_bodyweight":
      return set.actualLoadKg !== null && set.actualReps !== null && set.actualReps > 0;
    case "reps":
      return set.actualReps !== null && set.actualReps > 0;
    case "duration":
      return set.durationSeconds !== null && set.durationSeconds > 0;
    case "distance_duration":
      return set.distanceM !== null && set.distanceM > 0 && set.durationSeconds !== null && set.durationSeconds > 0;
    case "distance_load":
      return set.distanceM !== null && set.distanceM > 0 && set.actualLoadKg !== null;
    default:
      return false;
  }
}

/** Compares two eligible working sets; positive when `a` is a better result. */
export function compareWorkingSets(a: AnalyticsSet, b: AnalyticsSet, metric: ExerciseMetric): number {
  switch (metric) {
    case "load":
    case "weighted_bodyweight":
      return (a.actualLoadKg ?? 0) - (b.actualLoadKg ?? 0) || (a.actualReps ?? 0) - (b.actualReps ?? 0);
    case "assisted_bodyweight":
      // More reps at less assistance is the stronger result.
      return (a.actualReps ?? 0) - (b.actualReps ?? 0) || (b.actualLoadKg ?? 0) - (a.actualLoadKg ?? 0);
    case "reps":
      return (a.actualReps ?? 0) - (b.actualReps ?? 0);
    case "duration":
      return (a.durationSeconds ?? 0) - (b.durationSeconds ?? 0);
    case "distance_duration":
      return (a.distanceM ?? 0) - (b.distanceM ?? 0) || (a.durationSeconds ?? 0) - (b.durationSeconds ?? 0);
    case "distance_load":
      return (a.distanceM ?? 0) - (b.distanceM ?? 0) || (a.actualLoadKg ?? 0) - (b.actualLoadKg ?? 0);
    default:
      return 0;
  }
}

export function bestSetPrimaryValue(
  set: AnalyticsSet,
  metric: ExerciseMetric,
): { kind: BestSetValueKind; value: number; unit: MetricUnit } | null {
  if (!hasBestSetMetrics(set, metric)) return null;
  switch (metric) {
    case "load":
    case "weighted_bodyweight":
    case "assisted_bodyweight":
      return { kind: "load", value: set.actualLoadKg ?? 0, unit: "kg" };
    case "reps":
      return { kind: "reps", value: set.actualReps ?? 0, unit: "reps" };
    case "duration":
      return { kind: "duration", value: set.durationSeconds ?? 0, unit: "seconds" };
    case "distance_duration":
    case "distance_load":
      return { kind: "distance", value: set.distanceM ?? 0, unit: "m" };
    default:
      return null;
  }
}

export function bestWorkingSet(
  sets: AnalyticsSet[],
  snapshot: Pick<ExerciseSnapshot, "metric">,
): AnalyticsSet | null {
  const eligible = sets.filter((set) => isWorkingSet(set) && hasBestSetMetrics(set, snapshot.metric));
  if (eligible.length === 0) return null;
  return eligible.reduce((best, candidate) =>
    compareWorkingSets(candidate, best, snapshot.metric) > 0 ? candidate : best,
  );
}

/* -------------------------------------------------------------------------- */
/* Session summaries and training frequency                                   */
/* -------------------------------------------------------------------------- */

export interface SessionSummary {
  durationSeconds: number | null;
  totalSets: number;
  completedSets: number;
  workingSets: number;
  warmupSets: number;
  dropSets: number;
  failureSets: number;
  incompleteSets: number;
  exerciseCount: number;
  /** Sum of load × reps over supported working sets; null when none eligible. */
  volumeKg: number | null;
  /** Number of working sets on metrics where volume load is not meaningful. */
  volumeExcludedSets: number;
}

export function summarizeSession(workout: AnalyticsWorkout): SessionSummary {
  const durationSeconds =
    workout.endAt !== null
      ? Math.max(
          0,
          Math.round((new Date(workout.endAt).getTime() - new Date(workout.startAt).getTime()) / 1000),
        )
      : null;

  const summary: SessionSummary = {
    durationSeconds,
    totalSets: 0,
    completedSets: 0,
    workingSets: 0,
    warmupSets: 0,
    dropSets: 0,
    failureSets: 0,
    incompleteSets: 0,
    exerciseCount: workout.exercises.length,
    volumeKg: null,
    volumeExcludedSets: 0,
  };

  let volumeEligibleSets = 0;
  let volumeTotal = 0;

  for (const exercise of workout.exercises) {
    const counts = classifySetTypes(exercise.sets);
    summary.workingSets += counts.working;
    summary.warmupSets += counts.warmup;
    summary.dropSets += counts.drop;
    summary.failureSets += counts.failure;
    summary.incompleteSets += counts.incomplete;
    summary.totalSets += exercise.sets.length;
    summary.completedSets += exercise.sets.filter((set) => set.completedAt !== null).length;

    if (volumeUnsupportedReason(exercise.snapshot) !== null) {
      summary.volumeExcludedSets += counts.working;
      continue;
    }
    for (const set of exercise.sets) {
      if (!isWorkingSet(set) || set.actualLoadKg === null || set.actualReps === null || set.actualReps <= 0) {
        continue;
      }
      volumeEligibleSets += 1;
      volumeTotal += set.actualLoadKg * set.actualReps;
    }
  }

  summary.volumeKg = volumeEligibleSets > 0 ? volumeTotal : null;
  return summary;
}

export interface WeeklyFrequencyPoint {
  weekStart: string;
  count: number;
}

/** Completed sessions per Monday-based week in the user's timezone. */
export function weeklyFrequency(
  workouts: AnalyticsWorkout[],
  timezone: string,
  options: { weeks?: number; now?: Date } = {},
): WeeklyFrequencyPoint[] {
  const weeks = Math.max(1, options.weeks ?? 8);
  const now = options.now ?? new Date();
  const todayKey = localDateKey(now, timezone);
  const currentWeekStart = startOfWeekMonday(todayKey);
  const completed = completedWorkouts(workouts);

  const countsByWeek = new Map<string, number>();
  for (const workout of completed) {
    const dateKey = localDateKey(workout.startAt, workout.timezone);
    const weekStart = startOfWeekMonday(dateKey);
    countsByWeek.set(weekStart, (countsByWeek.get(weekStart) ?? 0) + 1);
  }

  const points: WeeklyFrequencyPoint[] = [];
  for (let index = weeks - 1; index >= 0; index -= 1) {
    const weekStart = addDaysToDateKey(currentWeekStart, -7 * index);
    points.push({ weekStart, count: countsByWeek.get(weekStart) ?? 0 });
  }
  return points;
}

/* -------------------------------------------------------------------------- */
/* Exercise references and progress                                           */
/* -------------------------------------------------------------------------- */

export interface ExerciseRef {
  key: string;
  exerciseId: string | null;
  name: string;
  snapshot: ExerciseSnapshot;
  lastDate: string;
  workoutCount: number;
}

/** Distinct comparable exercise variants present in completed workouts. */
export function listExerciseRefs(workouts: AnalyticsWorkout[]): ExerciseRef[] {
  const map = new Map<string, ExerciseRef & { workoutIds: Set<string> }>();
  for (const workout of completedWorkouts(workouts)) {
    for (const exercise of workout.exercises) {
      const key = exerciseComparableKey(exercise);
      const existing = map.get(key);
      if (existing) {
        existing.workoutIds.add(workout.id);
        if (workout.startAt > existing.lastDate) {
          existing.lastDate = workout.startAt;
          existing.snapshot = exercise.snapshot;
        }
      } else {
        map.set(key, {
          key,
          exerciseId: exercise.exerciseId,
          name: exercise.snapshot.name,
          snapshot: exercise.snapshot,
          lastDate: workout.startAt,
          workoutCount: 0,
          workoutIds: new Set([workout.id]),
        });
      }
    }
  }
  return [...map.values()]
    .map(({ workoutIds, ...ref }) => ({ ...ref, workoutCount: workoutIds.size }))
    .sort((a, b) => a.name.localeCompare(b.name) || b.lastDate.localeCompare(a.lastDate));
}

export interface ProgressPoint {
  workoutId: string;
  title: string;
  date: string;
  dateKey: string;
  timezone: string;
  workingSetCount: number;
  e1rm: number | null;
  volumeKg: number | null;
  totalReps: number | null;
  totalDurationSeconds: number | null;
  totalDistanceM: number | null;
  bestSet: {
    id: string;
    valueKind: BestSetValueKind;
    value: number;
    unit: MetricUnit;
    loadKg: number | null;
    reps: number | null;
    rpe: number | null;
    durationSeconds: number | null;
    distanceM: number | null;
  } | null;
}

export interface ExerciseProgress {
  key: string;
  exerciseId: string | null;
  name: string;
  snapshot: ExerciseSnapshot;
  points: ProgressPoint[];
  sessionCount: number;
  e1rmUnsupportedReason: string | null;
  volumeUnsupportedReason: string | null;
  latestE1rm: number | null;
  bestE1rm: number | null;
  latestVolumeKg: number | null;
  bestVolumeKg: number | null;
}

function sumKnown(values: (number | null)[]): number | null {
  const known = values.filter((value): value is number => value !== null);
  return known.length === 0 ? null : known.reduce((sum, value) => sum + value, 0);
}

/**
 * One progress point per completed workout where the comparable exercise
 * appears and has at least one completed working set.
 */
export function buildExerciseProgress(
  workouts: AnalyticsWorkout[],
  exerciseKey: string,
  options: { since?: Date | null } = {},
): ExerciseProgress | null {
  const sinceMs = options.since ? options.since.getTime() : null;
  const completed = completedWorkouts(workouts)
    .filter(
      (workout) =>
        sinceMs === null || new Date(workout.startAt).getTime() >= sinceMs,
    )
    .slice()
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
  const points: ProgressPoint[] = [];
  let snapshot: ExerciseSnapshot | null = null;
  let exerciseId: string | null = null;

  for (const workout of completed) {
    const entries = workout.exercises.filter((exercise) => exerciseComparableKey(exercise) === exerciseKey);
    if (entries.length === 0) continue;
    const workingSets = entries.flatMap((entry) => entry.sets.filter(isWorkingSet));
    if (workingSets.length === 0) continue;
    snapshot = entries[entries.length - 1].snapshot;
    exerciseId = entries[entries.length - 1].exerciseId;

    const e1rms = workingSets
      .map((set) => estimateE1rm(set, snapshot as ExerciseSnapshot))
      .filter((value): value is number => value !== null);
    const bestSet = bestWorkingSet(workingSets, snapshot);
    const bestMeta = bestSet ? bestSetPrimaryValue(bestSet, snapshot.metric) : null;
    const volumeValues = workingSets
      .filter((set) => set.actualLoadKg !== null && set.actualReps !== null && set.actualReps > 0)
      .map((set) => (set.actualLoadKg ?? 0) * (set.actualReps ?? 0));
    const volumeKg =
      volumeUnsupportedReason(snapshot) === null && volumeValues.length > 0
        ? volumeValues.reduce((sum, value) => sum + value, 0)
        : null;

    points.push({
      workoutId: workout.id,
      title: workout.title,
      date: workout.startAt,
      dateKey: localDateKey(workout.startAt, workout.timezone),
      timezone: workout.timezone,
      workingSetCount: workingSets.length,
      e1rm: e1rms.length > 0 ? Math.max(...e1rms) : null,
      volumeKg,
      totalReps: sumKnown(
        workingSets.filter((set) => set.actualReps !== null).map((set) => set.actualReps),
      ),
      totalDurationSeconds: sumKnown(
        workingSets
          .filter((set) => set.durationSeconds !== null)
          .map((set) => set.durationSeconds),
      ),
      totalDistanceM: sumKnown(
        workingSets.filter((set) => set.distanceM !== null).map((set) => set.distanceM),
      ),
      bestSet:
        bestSet && bestMeta
          ? {
              id: bestSet.id,
              valueKind: bestMeta.kind,
              value: bestMeta.value,
              unit: bestMeta.unit,
              loadKg: bestSet.actualLoadKg,
              reps: bestSet.actualReps,
              rpe: bestSet.actualRpe,
              durationSeconds: bestSet.durationSeconds,
              distanceM: bestSet.distanceM,
            }
          : null,
    });
  }

  if (!snapshot) return null;

  const e1rmValues = points.map((point) => point.e1rm).filter((value): value is number => value !== null);
  const volumeValues = points.map((point) => point.volumeKg).filter((value): value is number => value !== null);

  return {
    key: exerciseKey,
    exerciseId,
    name: snapshot.name,
    snapshot,
    points,
    sessionCount: points.length,
    e1rmUnsupportedReason: e1rmUnsupportedReason(snapshot),
    volumeUnsupportedReason: volumeUnsupportedReason(snapshot),
    latestE1rm: e1rmValues.length ? e1rmValues[e1rmValues.length - 1] : null,
    bestE1rm: e1rmValues.length ? Math.max(...e1rmValues) : null,
    latestVolumeKg: volumeValues.length ? volumeValues[volumeValues.length - 1] : null,
    bestVolumeKg: volumeValues.length ? Math.max(...volumeValues) : null,
  };
}

/* -------------------------------------------------------------------------- */
/* Personal records                                                           */
/* -------------------------------------------------------------------------- */

export interface PersonalRecordSetRef {
  workoutId: string;
  workoutTitle: string;
  date: string;
  dateKey: string;
  timezone: string;
  exerciseEntryId: string;
  /** One-based logged position of the exercise in the workout. */
  position: number;
  set: AnalyticsSet;
}

export interface PersonalRecord {
  key: string;
  exerciseId: string | null;
  name: string;
  snapshot: ExerciseSnapshot;
  comparable: boolean;
  comparabilityNote: string | null;
  sessionCount: number;
  workingSetCount: number;
  excludedSetCounts: SetClassificationCounts;
  bestSet: PersonalRecordSetRef | null;
  bestSetValue: number | null;
  bestSetValueKind: BestSetValueKind | null;
  bestSetUnit: MetricUnit | null;
  bestE1rm: { value: number; ref: PersonalRecordSetRef } | null;
  e1rmUnsupportedReason: string | null;
  bestVolume: { valueKg: number; workoutId: string; title: string; dateKey: string } | null;
  volumeUnsupportedReason: string | null;
}

export function comparabilityNote(snapshot: Pick<ExerciseSnapshot, "metric" | "convention">): string | null {
  if (snapshot.metric === "load" && !snapshot.convention) {
    return "Load convention is unknown; this exercise is not compared automatically with other records.";
  }
  return null;
}

/** Personal records grouped by exercise and comparable metric/load convention. */
export function computePersonalRecords(workouts: AnalyticsWorkout[]): PersonalRecord[] {
  const completed = completedWorkouts(workouts);
  const groups = new Map<
    string,
    {
      key: string;
      exerciseId: string | null;
      snapshot: ExerciseSnapshot;
      workoutIds: Set<string>;
      refs: PersonalRecordSetRef[];
      excluded: SetClassificationCounts;
      volumeByWorkout: Map<string, { valueKg: number; title: string; dateKey: string }>;
    }
  >();

  for (const workout of completed) {
    for (const exercise of workout.exercises) {
      const key = exerciseComparableKey(exercise);
      let group = groups.get(key);
      if (!group) {
        group = {
          key,
          exerciseId: exercise.exerciseId,
          snapshot: exercise.snapshot,
          workoutIds: new Set(),
          refs: [],
          excluded: { working: 0, warmup: 0, drop: 0, failure: 0, incomplete: 0 },
          volumeByWorkout: new Map(),
        };
        groups.set(key, group);
      }
      group.workoutIds.add(workout.id);

      const counts = classifySetTypes(exercise.sets);
      group.excluded.warmup += counts.warmup;
      group.excluded.drop += counts.drop;
      group.excluded.failure += counts.failure;
      group.excluded.incomplete += counts.incomplete;

      const workingSets = exercise.sets.filter(isWorkingSet);
      for (const set of workingSets) {
        group.refs.push({
          workoutId: workout.id,
          workoutTitle: workout.title,
          date: workout.startAt,
          dateKey: localDateKey(workout.startAt, workout.timezone),
          timezone: workout.timezone,
          exerciseEntryId: exercise.id,
          position: exercise.loggedPosition + 1,
          set,
        });
      }

      if (volumeUnsupportedReason(exercise.snapshot) === null) {
        const eligible = workingSets.filter(
          (set) => set.actualLoadKg !== null && set.actualReps !== null && set.actualReps > 0,
        );
        if (eligible.length > 0) {
          const total = eligible.reduce(
            (sum, set) => sum + (set.actualLoadKg ?? 0) * (set.actualReps ?? 0),
            0,
          );
          const current = group.volumeByWorkout.get(workout.id);
          group.volumeByWorkout.set(workout.id, {
            valueKg: (current?.valueKg ?? 0) + total,
            title: workout.title,
            dateKey: localDateKey(workout.startAt, workout.timezone),
          });
        }
      }
    }
  }

  const records: PersonalRecord[] = [];
  for (const group of groups.values()) {
    const { snapshot } = group;
    const best = group.refs.reduce<PersonalRecordSetRef | null>((current, candidate) => {
      if (!current) return candidate;
      return compareWorkingSets(candidate.set, current.set, snapshot.metric) > 0 ? candidate : current;
    }, null);
    const bestMeta = best ? bestSetPrimaryValue(best.set, snapshot.metric) : null;

    let bestE1rm: { value: number; ref: PersonalRecordSetRef } | null = null;
    if (e1rmUnsupportedReason(snapshot) === null) {
      for (const ref of group.refs) {
        const estimate = estimateE1rm(ref.set, snapshot);
        if (estimate !== null && (!bestE1rm || estimate > bestE1rm.value)) {
          bestE1rm = { value: estimate, ref };
        }
      }
    }

    let bestVolume: PersonalRecord["bestVolume"] = null;
    if (volumeUnsupportedReason(snapshot) === null) {
      for (const [workoutId, entry] of group.volumeByWorkout) {
        if (!bestVolume || entry.valueKg > bestVolume.valueKg) {
          bestVolume = { valueKg: entry.valueKg, workoutId, title: entry.title, dateKey: entry.dateKey };
        }
      }
    }

    const note = comparabilityNote(snapshot);
    records.push({
      key: group.key,
      exerciseId: group.exerciseId,
      name: snapshot.name,
      snapshot,
      comparable: note === null,
      comparabilityNote: note,
      sessionCount: group.workoutIds.size,
      workingSetCount: group.refs.length,
      excludedSetCounts: {
        working: group.refs.length,
        warmup: group.excluded.warmup,
        drop: group.excluded.drop,
        failure: group.excluded.failure,
        incomplete: group.excluded.incomplete,
      },
      bestSet: best,
      bestSetValue: bestMeta?.value ?? null,
      bestSetValueKind: bestMeta?.kind ?? null,
      bestSetUnit: bestMeta?.unit ?? null,
      bestE1rm,
      e1rmUnsupportedReason: e1rmUnsupportedReason(snapshot),
      bestVolume,
      volumeUnsupportedReason: volumeUnsupportedReason(snapshot),
    });
  }

  return records.sort(
    (a, b) =>
      a.name.localeCompare(b.name) ||
      a.snapshot.metric.localeCompare(b.snapshot.metric) ||
      String(a.snapshot.convention ?? "").localeCompare(String(b.snapshot.convention ?? "")),
  );
}

/** Median helper re-exported so UI/tests share the same quantile definition. */
export function median(values: number[]): number | null {
  const result = quantile(values, 0.5);
  return typeof result === "number" && Number.isFinite(result) ? result : null;
}

export type { AnalyticsWorkout, AnalyticsExercise, AnalyticsSet };
