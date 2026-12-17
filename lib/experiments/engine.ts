import { compareGroups } from "@/lib/analytics/metrics.js";
import {
  EXPLORER_EXCLUSION_LABELS,
  buildContextExplorer,
  contextFactors,
  getFactor,
  getOutcome,
  type ExplorerFilters,
  type FactorDefinition,
  type FactorId,
  type OutcomeDefinition,
  type OutcomeId,
} from "@/lib/analytics/context";
import { localDateKey } from "@/lib/analytics/dates";
import { completedWorkouts, exerciseComparableKey } from "@/lib/analytics/engine";
import type { AnalyticsWorkout } from "@/lib/analytics/types";
import type { ExerciseMetric, LoadConvention } from "@/lib/types";

export interface ExperimentCriteria {
  factor: FactorId;
  /** Snapshot of the factor's two comparison categories at registration time. */
  categories: [string, string];
  factorDescription: string;
  exerciseKey: string;
  exerciseName: string;
  metric: ExerciseMetric;
  convention: LoadConvention | null;
  outcome: OutcomeId;
  filters: ExplorerFilters;
  /** Label of the routine filter captured for readable version history. */
  routineLabel: string | null;
  targetN: number | null;
  dateRangeStart: string | null;
  dateRangeEnd: string | null;
  /** IANA timezone used when the criteria were registered. */
  timezone: string;
}

export interface ExperimentTiming {
  kind: "retrospective" | "prospective" | "mixed";
  label: string;
  description: string;
  registeredDateKey: string;
}

export type ExperimentReasonCode =
  | "outside_date_range"
  | "exercise_not_logged"
  | "exercise_not_found"
  | "missing_context"
  | "outcome_unavailable"
  | "outcome_not_supported"
  | "routine_filter"
  | "position_filter"
  | "no_working_sets"
  | "rep_range_filter"
  | "rpe_range_filter";

export const EXPERIMENT_REASON_LABELS: Record<string, string> = {
  ...EXPLORER_EXCLUSION_LABELS,
  outside_date_range: "Outside the experiment date range",
  exercise_not_logged: "Exercise not logged in this workout",
  exercise_not_found: "Exercise snapshot not found in completed workouts",
  missing_context: "Missing check-in context for this factor",
  outcome_unavailable: "Outcome could not be computed from recorded values",
  outcome_not_supported: "Outcome is not supported for this exercise",
};

export function experimentReasonLabel(reason: string | null | undefined): string | null {
  if (!reason) return null;
  return EXPERIMENT_REASON_LABELS[reason] ?? reason.replaceAll("_", " ");
}

export interface ExperimentGroupSummary {
  label: string;
  n: number;
  median: number | null;
  iqr: [number, number] | null;
}

export interface ExperimentMembershipRow {
  workoutId: string;
  title: string;
  date: string;
  dateKey: string;
  timezone: string;
  included: boolean;
  reason: ExperimentReasonCode | null;
  reasonLabel: string | null;
  group: 0 | 1 | null;
  groupLabel: string | null;
  value: number | null;
  workingSetCountUsed: number | null;
}

export interface ExperimentReasonCount {
  reason: string;
  label: string;
  count: number;
}

export interface ExperimentEvaluation {
  criteria: ExperimentCriteria;
  factor: FactorDefinition;
  outcome: OutcomeDefinition | null;
  exerciseFound: boolean;
  supported: boolean;
  unsupportedReason: string | null;
  timing: ExperimentTiming;
  totalCompletedWorkouts: number;
  includedCount: number;
  excludedCount: number;
  missingContext: number;
  excludedReasons: ExperimentReasonCount[];
  groups: [ExperimentGroupSummary, ExperimentGroupSummary];
  difference: number | null;
  differencePercent: number | null;
  differenceDenominatorLabel: string | null;
  status: string;
  caveats: string[];
  observations: ExperimentMembershipRow[];
  included: ExperimentMembershipRow[];
  excluded: ExperimentMembershipRow[];
}

function round(value: number, digits = 3): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/**
 * Stable fingerprint of the functional criteria. Labels, timezone and display
 * metadata are excluded so a metadata-only edit does not create a new version.
 */
export function experimentCriteriaFingerprint(criteria: ExperimentCriteria): string {
  return JSON.stringify({
    factor: criteria.factor,
    exerciseKey: criteria.exerciseKey,
    outcome: criteria.outcome,
    filters: {
      routine: criteria.filters.routine,
      position: criteria.filters.position,
      repMin: criteria.filters.repMin,
      repMax: criteria.filters.repMax,
      rpeMin: criteria.filters.rpeMin,
      rpeMax: criteria.filters.rpeMax,
    },
    targetN: criteria.targetN,
    dateRangeStart: criteria.dateRangeStart,
    dateRangeEnd: criteria.dateRangeEnd,
  });
}

export function criteriaAreEqual(a: ExperimentCriteria, b: ExperimentCriteria): boolean {
  return experimentCriteriaFingerprint(a) === experimentCriteriaFingerprint(b);
}

export function classifyExperimentTiming(
  criteria: Pick<ExperimentCriteria, "dateRangeStart" | "dateRangeEnd" | "timezone">,
  registeredAt: string,
): ExperimentTiming {
  const registeredDateKey = localDateKey(registeredAt, criteria.timezone || "UTC");
  const start = criteria.dateRangeStart;
  const end = criteria.dateRangeEnd;

  if (start !== null && start > registeredDateKey) {
    return {
      kind: "prospective",
      label: "Prospective",
      description:
        "The selected window starts after these criteria were registered, so observations accrue against pre-specified criteria.",
      registeredDateKey,
    };
  }
  if (end !== null && end < registeredDateKey) {
    return {
      kind: "retrospective",
      label: "Retrospective",
      description:
        "The selected window ended before these criteria were registered. This is a structured look back at existing data, not a pre-registered prediction.",
      registeredDateKey,
    };
  }
  return {
    kind: "mixed",
    label: "Retrospective + prospective",
    description:
      "The window includes dates at or before registration, so results combine existing data with observations recorded afterwards.",
    registeredDateKey,
  };
}

export function describeExperimentFilters(criteria: ExperimentCriteria): string {
  const parts: string[] = [];
  parts.push(
    criteria.filters.routine === "all"
      ? "Any routine / open session"
      : `Routine: ${criteria.routineLabel ?? "selected routine"}`,
  );
  parts.push(
    criteria.filters.position === "first"
      ? "First logged exercise only"
      : criteria.filters.position === "later"
        ? "After the first logged exercise"
        : "Any exercise position",
  );
  if (criteria.filters.repMin !== null || criteria.filters.repMax !== null) {
    parts.push(
      `Reps ${criteria.filters.repMin ?? "any"}–${criteria.filters.repMax ?? "any"}`,
    );
  }
  if (criteria.filters.rpeMin !== null || criteria.filters.rpeMax !== null) {
    parts.push(`RPE ${criteria.filters.rpeMin ?? "any"}–${criteria.filters.rpeMax ?? "any"}`);
  }
  return parts.join(" · ");
}

function emptyGroups(categories: [string, string]): [ExperimentGroupSummary, ExperimentGroupSummary] {
  return [
    { label: categories[0], n: 0, median: null, iqr: null },
    { label: categories[1], n: 0, median: null, iqr: null },
  ];
}

function timingCaveat(timing: ExperimentTiming): string {
  if (timing.kind === "prospective") {
    return "The date window starts after registration; if you change the criteria later, a new version is recorded and earlier observations remain tied to their version.";
  }
  if (timing.kind === "retrospective") {
    return "Criteria were registered after the selected sessions took place. Labelling this experiment does not turn a retrospective comparison into a prediction.";
  }
  return "The date window overlaps or precedes registration, so this view mixes retrospective and prospective observations and cannot support causal conclusions.";
}

/**
 * Evaluates one experiment criteria version against completed workouts. Each
 * completed workout receives a traceable membership record; only included
 * observations enter `compareGroups`, which preserves the n-gating thresholds.
 */
export function evaluateExperiment(
  workouts: AnalyticsWorkout[],
  criteria: ExperimentCriteria,
  registeredAt: string,
): ExperimentEvaluation {
  const completed = completedWorkouts(workouts)
    .slice()
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
  const factor = getFactor(criteria.factor) ?? contextFactors[0];
  const categories: [string, string] = criteria.categories ?? factor.groups;
  const timing = classifyExperimentTiming(criteria, registeredAt);
  const requestedOutcome = getOutcome(criteria.outcome);

  const explorer = buildContextExplorer(completed, {
    exerciseKey: criteria.exerciseKey,
    factorId: criteria.factor,
    outcomeId: criteria.outcome,
    filters: criteria.filters,
  });

  const baseCaveats = [
    ...explorer.caveats,
    timingCaveat(timing),
    "Observation membership is recorded per criteria version. Editing criteria creates a new version and recomputes membership for that version only.",
  ];

  const rangeStart = criteria.dateRangeStart;
  const rangeEnd = criteria.dateRangeEnd;
  const isOutsideRange = (dateKey: string) =>
    (rangeStart !== null && dateKey < rangeStart) || (rangeEnd !== null && dateKey > rangeEnd);

  const explorerRows = new Map(explorer.rows.map((row) => [row.workoutId, row]));
  const explorerExcluded = new Map(explorer.excludedRows.map((row) => [row.workoutId, row]));

  const observations: ExperimentMembershipRow[] = [];

  const pushExcluded = (
    workout: AnalyticsWorkout,
    reason: ExperimentReasonCode,
    extra: {
      value?: number | null;
      workingSetCountUsed?: number | null;
      group?: 0 | 1 | null;
    } = {},
  ) => {
    const row: ExperimentMembershipRow = {
      workoutId: workout.id,
      title: workout.title,
      date: workout.startAt,
      dateKey: localDateKey(workout.startAt, workout.timezone),
      timezone: workout.timezone,
      included: false,
      reason,
      reasonLabel: experimentReasonLabel(reason),
      group: extra.group ?? null,
      groupLabel: null,
      value: extra.value ?? null,
      workingSetCountUsed: extra.workingSetCountUsed ?? null,
    };
    observations.push(row);
  };

  if (!explorer.exerciseFound) {
    for (const workout of completed) {
      const dateKey = localDateKey(workout.startAt, workout.timezone);
      pushExcluded(
        workout,
        isOutsideRange(dateKey) ? "outside_date_range" : "exercise_not_found",
      );
    }
    const sorted = observations.slice().sort((a, b) => b.date.localeCompare(a.date));
    return {
      criteria,
      factor,
      outcome: requestedOutcome,
      exerciseFound: false,
      supported: false,
      unsupportedReason: "No completed workouts currently contain this exercise snapshot.",
      timing,
      totalCompletedWorkouts: completed.length,
      includedCount: 0,
      excludedCount: sorted.length,
      missingContext: 0,
      excludedReasons: countReasons(sorted),
      groups: emptyGroups(categories),
      difference: null,
      differencePercent: null,
      differenceDenominatorLabel: null,
      status: "Insufficient observations",
      caveats: baseCaveats,
      observations: sorted,
      included: [],
      excluded: sorted,
    };
  }

  if (!explorer.supported) {
    for (const workout of completed) {
      const dateKey = localDateKey(workout.startAt, workout.timezone);
      if (isOutsideRange(dateKey)) {
        pushExcluded(workout, "outside_date_range");
        continue;
      }
      const hasExercise = workout.exercises.some(
        (exercise) => exerciseComparableKey(exercise) === criteria.exerciseKey,
      );
      pushExcluded(workout, hasExercise ? "outcome_not_supported" : "exercise_not_logged");
    }
    const sorted = observations.slice().sort((a, b) => b.date.localeCompare(a.date));
    return {
      criteria,
      factor,
      outcome: requestedOutcome ?? explorer.outcome,
      exerciseFound: true,
      supported: false,
      unsupportedReason: explorer.unsupportedReason ?? "This outcome is not supported for this exercise.",
      timing,
      totalCompletedWorkouts: completed.length,
      includedCount: 0,
      excludedCount: sorted.length,
      missingContext: 0,
      excludedReasons: countReasons(sorted),
      groups: emptyGroups(categories),
      difference: null,
      differencePercent: null,
      differenceDenominatorLabel: null,
      status: "Insufficient observations",
      caveats: baseCaveats,
      observations: sorted,
      included: [],
      excluded: sorted,
    };
  }

  for (const workout of completed) {
    const dateKey = localDateKey(workout.startAt, workout.timezone);
    if (isOutsideRange(dateKey)) {
      pushExcluded(workout, "outside_date_range");
      continue;
    }

    const explorerRow = explorerRows.get(workout.id);
    if (explorerRow) {
      if (explorerRow.group === null) {
        pushExcluded(workout, "missing_context", {
          value: explorerRow.value,
          workingSetCountUsed: explorerRow.workingSetCountUsed,
        });
        continue;
      }
      const row: ExperimentMembershipRow = {
        workoutId: workout.id,
        title: workout.title,
        date: workout.startAt,
        dateKey,
        timezone: workout.timezone,
        included: true,
        reason: null,
        reasonLabel: null,
        group: explorerRow.group,
        groupLabel: categories[explorerRow.group],
        value: explorerRow.value,
        workingSetCountUsed: explorerRow.workingSetCountUsed,
      };
      observations.push(row);
      continue;
    }

    const excludedRow = explorerExcluded.get(workout.id);
    if (excludedRow) {
      const knownReason =
        excludedRow.reason in EXPERIMENT_REASON_LABELS
          ? (excludedRow.reason as ExperimentReasonCode)
          : "outcome_unavailable";
      pushExcluded(workout, knownReason);
      continue;
    }

    const hasExercise = workout.exercises.some(
      (exercise) => exerciseComparableKey(exercise) === criteria.exerciseKey,
    );
    pushExcluded(workout, hasExercise ? "outcome_unavailable" : "exercise_not_logged");
  }

  const included = observations.filter((row) => row.included);
  const excluded = observations.filter((row) => !row.included);

  const observed = included.map((row) => ({
    value: row.value as number,
    context: row.group as 0 | 1,
  }));
  const compared = compareGroups(observed, (context: unknown) =>
    context === 0 || context === 1 ? context : null,
  ) as {
    groups: { n: number; median: number | null; iqr: unknown }[];
    missing: number;
    difference: number | null;
    status: string;
  };

  const buildGroup = (index: 0 | 1): ExperimentGroupSummary => {
    const group = compared.groups[index] ?? { n: 0, median: null, iqr: null };
    const iqr =
      Array.isArray(group.iqr) && group.iqr.length === 2
        ? ([Number(group.iqr[0]), Number(group.iqr[1])] as [number, number])
        : null;
    return {
      label: categories[index],
      n: group.n,
      median:
        typeof group.median === "number" && Number.isFinite(group.median)
          ? round(group.median)
          : null,
      iqr: iqr ? [round(iqr[0]), round(iqr[1])] : null,
    };
  };

  const groups: [ExperimentGroupSummary, ExperimentGroupSummary] = [buildGroup(0), buildGroup(1)];
  const difference =
    typeof compared.difference === "number" && Number.isFinite(compared.difference)
      ? round(compared.difference)
      : null;
  const differencePercent =
    difference !== null && groups[1].median !== null && groups[1].median !== 0
      ? round((difference / groups[1].median) * 100, 1)
      : null;

  const sorted = observations.slice().sort((a, b) => b.date.localeCompare(a.date));
  const sortedIncluded = sorted.filter((row) => row.included);
  const sortedExcluded = sorted.filter((row) => !row.included);

  return {
    criteria,
    factor,
    outcome: explorer.outcome ?? requestedOutcome,
    exerciseFound: true,
    supported: true,
    unsupportedReason: null,
    timing,
    totalCompletedWorkouts: completed.length,
    includedCount: included.length,
    excludedCount: excluded.length,
    missingContext: excluded.filter((row) => row.reason === "missing_context").length,
    excludedReasons: countReasons(sortedExcluded),
    groups,
    difference,
    differencePercent,
    differenceDenominatorLabel: differencePercent !== null ? groups[1].label : null,
    status: compared.status,
    caveats: baseCaveats,
    observations: sorted,
    included: sortedIncluded,
    excluded: sortedExcluded,
  };
}

function countReasons(rows: ExperimentMembershipRow[]): ExperimentReasonCount[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!row.reason) continue;
    counts.set(row.reason, (counts.get(row.reason) ?? 0) + 1);
  }
  return [...counts.entries()].map(([reason, count]) => ({
    reason,
    label: experimentReasonLabel(reason) ?? reason,
    count,
  }));
}

