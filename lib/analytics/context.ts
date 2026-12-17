import type { CheckInFields, ExerciseMetric, ExerciseSnapshot, MealStatus } from "../types";
import { compareGroups } from "./metrics.js";
import {
  completedWorkouts,
  e1rmUnsupportedReason,
  estimateE1rm,
  exerciseComparableKey,
  isWorkingSet,
  volumeUnsupportedReason,
  type MetricUnit,
} from "./engine";
import { elapsedDaysBetween, localDateKey, localTimeMinutes } from "./dates";
import type { AnalyticsSet, AnalyticsWorkout } from "./types";

/* -------------------------------------------------------------------------- */
/* Outcomes                                                                   */
/* -------------------------------------------------------------------------- */

export type OutcomeId =
  | "e1rm"
  | "volume_load"
  | "best_load"
  | "best_reps"
  | "total_reps"
  | "total_duration"
  | "best_duration"
  | "total_distance"
  | "best_distance";

export interface OutcomeDefinition {
  id: OutcomeId;
  label: string;
  unit: MetricUnit;
  description: string;
  supportedMetrics: ExerciseMetric[];
  compute: (
    sets: AnalyticsSet[],
    snapshot: Pick<ExerciseSnapshot, "metric" | "convention">,
  ) => number | null;
}

function maxOf(values: number[]): number | null {
  return values.length ? Math.max(...values) : null;
}

function sumOf(values: number[]): number | null {
  return values.length ? values.reduce((sum, value) => sum + value, 0) : null;
}

export const explorerOutcomes: OutcomeDefinition[] = [
  {
    id: "e1rm",
    label: "Estimated 1RM (Epley)",
    unit: "kg",
    description:
      "Highest Epley estimate across completed working sets (1–10 reps; 1 rep = observed load). Not a measured 1RM.",
    supportedMetrics: ["load"],
    compute: (sets, snapshot) => {
      if (e1rmUnsupportedReason(snapshot) !== null) return null;
      const values = sets
        .map((set) => estimateE1rm(set, snapshot))
        .filter((value): value is number => value !== null);
      return maxOf(values);
    },
  },
  {
    id: "volume_load",
    label: "Working-set volume load",
    unit: "kg",
    description: "Sum of load × reps across completed working sets.",
    supportedMetrics: ["load"],
    compute: (sets, snapshot) => {
      if (volumeUnsupportedReason(snapshot) !== null) return null;
      const values = sets
        .filter(
          (set) =>
            isWorkingSet(set) &&
            set.actualLoadKg !== null &&
            set.actualReps !== null &&
            set.actualReps > 0,
        )
        .map((set) => (set.actualLoadKg ?? 0) * (set.actualReps ?? 0));
      return sumOf(values);
    },
  },
  {
    id: "best_load",
    label: "Best working-set load",
    unit: "kg",
    description: "Highest load recorded on a completed working set.",
    supportedMetrics: ["load", "weighted_bodyweight"],
    compute: (sets) => {
      const values = sets
        .filter(
          (set) =>
            isWorkingSet(set) &&
            set.actualLoadKg !== null &&
            set.actualReps !== null &&
            set.actualReps > 0,
        )
        .map((set) => set.actualLoadKg as number);
      return maxOf(values);
    },
  },
  {
    id: "best_reps",
    label: "Best working-set reps",
    unit: "reps",
    description: "Most reps completed in a single working set.",
    supportedMetrics: ["load", "reps", "weighted_bodyweight", "assisted_bodyweight"],
    compute: (sets) => {
      const values = sets
        .filter((set) => isWorkingSet(set) && set.actualReps !== null && set.actualReps > 0)
        .map((set) => set.actualReps as number);
      return maxOf(values);
    },
  },
  {
    id: "total_reps",
    label: "Total working-set reps",
    unit: "reps",
    description: "Sum of reps across completed working sets.",
    supportedMetrics: ["load", "reps", "weighted_bodyweight", "assisted_bodyweight"],
    compute: (sets) => {
      const values = sets
        .filter((set) => isWorkingSet(set) && set.actualReps !== null && set.actualReps > 0)
        .map((set) => set.actualReps as number);
      return sumOf(values);
    },
  },
  {
    id: "total_duration",
    label: "Total working-set duration",
    unit: "seconds",
    description: "Sum of hold durations across completed working sets.",
    supportedMetrics: ["duration", "distance_duration"],
    compute: (sets) => {
      const values = sets
        .filter((set) => isWorkingSet(set) && set.durationSeconds !== null && set.durationSeconds > 0)
        .map((set) => set.durationSeconds as number);
      return sumOf(values);
    },
  },
  {
    id: "best_duration",
    label: "Longest working-set duration",
    unit: "seconds",
    description: "Longest single completed working set.",
    supportedMetrics: ["duration", "distance_duration"],
    compute: (sets) => {
      const values = sets
        .filter((set) => isWorkingSet(set) && set.durationSeconds !== null && set.durationSeconds > 0)
        .map((set) => set.durationSeconds as number);
      return maxOf(values);
    },
  },
  {
    id: "total_distance",
    label: "Total working-set distance",
    unit: "m",
    description: "Sum of distance across completed working sets.",
    supportedMetrics: ["distance_duration", "distance_load"],
    compute: (sets) => {
      const values = sets
        .filter((set) => isWorkingSet(set) && set.distanceM !== null && set.distanceM > 0)
        .map((set) => set.distanceM as number);
      return sumOf(values);
    },
  },
  {
    id: "best_distance",
    label: "Longest working-set distance",
    unit: "m",
    description: "Longest distance completed in a single working set.",
    supportedMetrics: ["distance_duration", "distance_load"],
    compute: (sets) => {
      const values = sets
        .filter((set) => isWorkingSet(set) && set.distanceM !== null && set.distanceM > 0)
        .map((set) => set.distanceM as number);
      return maxOf(values);
    },
  },
];

export const defaultOutcomeByMetric: Record<ExerciseMetric, OutcomeId> = {
  load: "e1rm",
  reps: "total_reps",
  weighted_bodyweight: "total_reps",
  assisted_bodyweight: "best_reps",
  duration: "total_duration",
  distance_duration: "total_distance",
  distance_load: "total_distance",
};

export function getOutcome(id: string | null | undefined): OutcomeDefinition | null {
  if (!id) return null;
  return explorerOutcomes.find((outcome) => outcome.id === id) ?? null;
}

export function outcomesForMetric(metric: ExerciseMetric): OutcomeDefinition[] {
  return explorerOutcomes.filter((outcome) => outcome.supportedMetrics.includes(metric));
}

/* -------------------------------------------------------------------------- */
/* Context factors                                                            */
/* -------------------------------------------------------------------------- */

export interface FactorContext {
  sleepHours?: number | null;
  sleepQuality?: number | null;
  energy?: number | null;
  mealTimingMinutes?: number | null;
  mealStatus?: MealStatus | null;
  caffeineUsed?: boolean | null;
  caffeineMg?: number | null;
  stress?: number | null;
  hydrationFeeling?: number | null;
  soreness?: number | null;
  workoutTimeMinutes: number;
  /** One-based logged position of the exercise in the workout. */
  exercisePosition: number;
  daysSincePreviousWorkout: number | null;
}

export type FactorId =
  | "sleep_hours"
  | "sleep_quality"
  | "energy"
  | "meal_timing"
  | "meal_status"
  | "caffeine"
  | "stress"
  | "soreness"
  | "workout_time"
  | "exercise_position"
  | "days_since_previous";

export interface FactorDefinition {
  id: FactorId;
  label: string;
  description: string;
  groups: [string, string];
  source: "check_in" | "automatic";
  classify: (context: FactorContext) => 0 | 1 | null;
}

function ordinalGroup(value: number | null | undefined, highFirst = true): 0 | 1 | null {
  if (value === null || value === undefined) return null;
  if (highFirst) return value >= 4 ? 0 : 1;
  return value <= 2 ? 0 : 1;
}

export const contextFactors: FactorDefinition[] = [
  {
    id: "sleep_hours",
    label: "Sleep duration",
    description: "Compare sessions after at least 7 hours of sleep with shorter nights.",
    groups: ["7 h or more", "Under 7 h"],
    source: "check_in",
    classify: (context) => {
      if (context.sleepHours === null || context.sleepHours === undefined) return null;
      return context.sleepHours < 7 ? 1 : 0;
    },
  },
  {
    id: "sleep_quality",
    label: "Sleep quality",
    description: "Self-rated sleep quality, 1–5.",
    groups: ["Rated 4–5", "Rated 1–3"],
    source: "check_in",
    classify: (context) => ordinalGroup(context.sleepQuality),
  },
  {
    id: "energy",
    label: "Energy",
    description: "Self-rated energy before training, 1–5.",
    groups: ["Rated 4–5", "Rated 1–3"],
    source: "check_in",
    classify: (context) => ordinalGroup(context.energy),
  },
  {
    id: "meal_timing",
    label: "Time since last meal",
    description: "Reported minutes since the last meal before training.",
    groups: ["Within 2 h", "More than 2 h"],
    source: "check_in",
    classify: (context) => {
      if (context.mealTimingMinutes === null || context.mealTimingMinutes === undefined) return null;
      return context.mealTimingMinutes <= 120 ? 0 : 1;
    },
  },
  {
    id: "meal_status",
    label: "Meal status",
    description: "Whether a meal was eaten before training (prefer not to say stays unknown).",
    groups: ["Ate a meal", "Not eaten"],
    source: "check_in",
    classify: (context) => {
      const status = context.mealStatus;
      if (!status || status === "prefer_not_to_say") return null;
      return status === "not_eaten" ? 1 : 0;
    },
  },
  {
    id: "caffeine",
    label: "Caffeine",
    description: "Whether caffeine was reported before training.",
    groups: ["Caffeine used", "No caffeine"],
    source: "check_in",
    classify: (context) => {
      if (typeof context.caffeineUsed !== "boolean") return null;
      return context.caffeineUsed ? 0 : 1;
    },
  },
  {
    id: "stress",
    label: "Stress",
    description: "Self-rated stress before training, 1–5.",
    groups: ["Low (1–2)", "Higher (3–5)"],
    source: "check_in",
    classify: (context) => ordinalGroup(context.stress, false),
  },
  {
    id: "soreness",
    label: "Soreness",
    description: "Self-rated soreness before training, 1–5.",
    groups: ["Low (1–2)", "Higher (3–5)"],
    source: "check_in",
    classify: (context) => ordinalGroup(context.soreness, false),
  },
  {
    id: "workout_time",
    label: "Workout time",
    description: "Local start time of the session in the timezone captured when it was logged.",
    groups: ["12:00 or later", "Before 12:00"],
    source: "automatic",
    classify: (context) => (context.workoutTimeMinutes >= 720 ? 0 : 1),
  },
  {
    id: "exercise_position",
    label: "Exercise position",
    description: "Whether this exercise was logged first or later in the session.",
    groups: ["First exercise", "After the first"],
    source: "automatic",
    classify: (context) => (context.exercisePosition <= 1 ? 0 : 1),
  },
  {
    id: "days_since_previous",
    label: "Days since previous workout",
    description: "Elapsed time since the previous completed workout (regardless of exercise).",
    groups: ["3 or more days", "Under 3 days"],
    source: "automatic",
    classify: (context) => {
      if (context.daysSincePreviousWorkout === null || context.daysSincePreviousWorkout === undefined) {
        return null;
      }
      return context.daysSincePreviousWorkout >= 3 ? 0 : 1;
    },
  },
];

export function getFactor(id: string | null | undefined): FactorDefinition | null {
  if (!id) return null;
  return contextFactors.find((factor) => factor.id === id) ?? null;
}

/* -------------------------------------------------------------------------- */
/* Filters                                                                    */
/* -------------------------------------------------------------------------- */

export interface ExplorerFilters {
  routine: string;
  position: "all" | "first" | "later";
  repMin: number | null;
  repMax: number | null;
  rpeMin: number | null;
  rpeMax: number | null;
}

export const EMPTY_EXPLORER_FILTERS: ExplorerFilters = {
  routine: "all",
  position: "all",
  repMin: null,
  repMax: null,
  rpeMin: null,
  rpeMax: null,
};

export interface RoutineFilterOption {
  value: string;
  label: string;
}

export function routineFilterValue(workout: AnalyticsWorkout): string {
  return workout.sourceRoutineId ?? "open";
}

export function listRoutineFilterOptions(workouts: AnalyticsWorkout[]): RoutineFilterOption[] {
  const seen = new Map<string, string>();
  for (const workout of completedWorkouts(workouts)) {
    const value = routineFilterValue(workout);
    if (seen.has(value)) continue;
    const label =
      workout.planSnapshot?.routineTitle?.trim() ||
      (workout.sourceRoutineId ? "Saved routine" : "Open session");
    seen.set(value, label);
  }
  const options = [...seen.entries()].map(([value, label]) => ({ value, label }));
  const labelCounts = new Map<string, number>();
  for (const option of options) {
    labelCounts.set(option.label, (labelCounts.get(option.label) ?? 0) + 1);
  }
  return options
    .map((option) => ({
      ...option,
      label:
        (labelCounts.get(option.label) ?? 0) > 1 && option.value !== "open"
          ? `${option.label} (${option.value.slice(0, 8)})`
          : option.label,
    }))
    .sort((a, b) => a.label.localeCompare(b.label) || a.value.localeCompare(b.value));
}

function parseOptionalFilterNumber(raw: unknown, max: number): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const value = typeof raw === "number" ? raw : Number(String(raw).trim());
  if (!Number.isFinite(value) || value < 0 || value > max) return null;
  return value;
}

export function normalizeExplorerFilters(
  input: Partial<Record<keyof ExplorerFilters, unknown>> | null | undefined,
  routineOptions: RoutineFilterOption[] = [],
): ExplorerFilters {
  if (!input) return { ...EMPTY_EXPLORER_FILTERS };
  const routineRaw = typeof input.routine === "string" ? input.routine : "all";
  const routine =
    routineRaw === "all" || routineOptions.some((option) => option.value === routineRaw)
      ? routineRaw
      : "all";
  const positionRaw = input.position;
  const position = positionRaw === "first" || positionRaw === "later" ? positionRaw : "all";
  return {
    routine,
    position,
    repMin: parseOptionalFilterNumber(input.repMin, 999),
    repMax: parseOptionalFilterNumber(input.repMax, 999),
    rpeMin: parseOptionalFilterNumber(input.rpeMin, 10),
    rpeMax: parseOptionalFilterNumber(input.rpeMax, 10),
  };
}

function normalizeRange(min: number | null, max: number | null): [number | null, number | null] {
  if (min !== null && max !== null && min > max) return [max, min];
  return [min, max];
}

/* -------------------------------------------------------------------------- */
/* Explorer                                                                   */
/* -------------------------------------------------------------------------- */

export interface ExplorerRow {
  workoutId: string;
  title: string;
  date: string;
  dateKey: string;
  timezone: string;
  value: number;
  group: 0 | 1 | null;
  groupLabel: string;
  context: CheckInFields | null;
  workoutTimeMinutes: number;
  workoutTimeLabel: string;
  exercisePosition: number;
  daysSincePreviousWorkout: number | null;
  routineLabel: string;
  workingSetCountUsed: number;
  source: "real" | "sample";
}

export interface ExcludedRow {
  workoutId: string;
  title: string;
  date: string;
  dateKey: string;
  timezone: string;
  reason: string;
  reasonLabel: string;
}

export interface ExplorerGroupSummary {
  label: string;
  n: number;
  median: number | null;
  iqr: [number, number] | null;
}

export interface ContextExplorerResult {
  exerciseKey: string;
  exerciseFound: boolean;
  exerciseId: string | null;
  exerciseName: string | null;
  snapshot: ExerciseSnapshot | null;
  factor: FactorDefinition;
  outcome: OutcomeDefinition | null;
  outcomeId: OutcomeId | null;
  supported: boolean;
  unsupportedReason: string | null;
  totalCompletedWorkouts: number;
  workoutsWithExercise: number;
  eligibleObservations: number;
  missingContext: number;
  excludedWorkouts: number;
  excludedReasons: { reason: string; label: string; count: number }[];
  groups: [ExplorerGroupSummary, ExplorerGroupSummary];
  difference: number | null;
  differencePercent: number | null;
  differenceDenominatorLabel: string | null;
  status: string;
  rows: ExplorerRow[];
  excludedRows: ExcludedRow[];
  filters: ExplorerFilters;
  routineOptions: RoutineFilterOption[];
  caveats: string[];
}

export const EXPLORER_EXCLUSION_LABELS: Record<string, string> = {
  routine_filter: "Excluded by routine filter",
  position_filter: "Excluded by logged-position filter",
  no_working_sets: "No completed working sets",
  rep_range_filter: "No working sets in the rep range",
  rpe_range_filter: "No working sets with RPE in range",
  outcome_unavailable: "Outcome could not be computed from recorded values",
};

function formatClock(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

const BASE_CAVEATS = [
  "These are observational associations in your own logs — not proof of cause and effect.",
  "Each completed workout contributes at most one observation per exercise; multiple sets are never treated as independent samples.",
  "Only completed normal working sets are used. Warm-up, drop and failure sets are classified separately and excluded from strength summaries.",
  "Missing or skipped check-in fields stay unknown and are counted outside both groups — they are never inferred as zero, no caffeine, or good sleep.",
  "Training program, time of day, fatigue, exercise order and equipment can all vary between sessions and may explain differences.",
];

function factorCaveats(factor: FactorId): string[] {
  if (factor === "exercise_position") {
    return [
      "Logged position reflects where the exercise appears in the recorded workout log, not necessarily the physical order performed.",
    ];
  }
  if (factor === "days_since_previous") {
    return [
      "Days since previous workout is elapsed time between session start timestamps of completed workouts.",
    ];
  }
  if (factor === "workout_time") {
    return [
      "Workout time uses the local start time in the IANA timezone captured when the session was logged.",
    ];
  }
  return [];
}

export interface ExplorerOptions {
  exerciseKey: string;
  factorId?: string | null;
  outcomeId?: string | null;
  filters?: Partial<Record<keyof ExplorerFilters, unknown>> | null;
}

function emptyGroups(factor: FactorDefinition): [ExplorerGroupSummary, ExplorerGroupSummary] {
  return [
    { label: factor.groups[0], n: 0, median: null, iqr: null },
    { label: factor.groups[1], n: 0, median: null, iqr: null },
  ];
}

/**
 * Builds the one-observation-per-workout context comparison for an exercise,
 * outcome, factor and optional filters. Descriptive only; delegates group
 * statistics and sample-size gating to `compareGroups`.
 */
export function buildContextExplorer(
  workouts: AnalyticsWorkout[],
  options: ExplorerOptions,
): ContextExplorerResult {
  const completed = completedWorkouts(workouts)
    .slice()
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
  const factor = getFactor(options.factorId) ?? contextFactors[0];
  const routineOptions = listRoutineFilterOptions(completed);
  const filters = normalizeExplorerFilters(options.filters, routineOptions);
  const [repMin, repMax] = normalizeRange(filters.repMin, filters.repMax);
  const [rpeMin, rpeMax] = normalizeRange(filters.rpeMin, filters.rpeMax);

  let snapshot: ContextExplorerResult["snapshot"] = null;
  let exerciseId: string | null = null;
  const workoutsWithExercise = completed.filter((workout) =>
    workout.exercises.some((exercise) => exerciseComparableKey(exercise) === options.exerciseKey),
  ).length;
  for (const workout of completed) {
    for (const exercise of workout.exercises) {
      if (exerciseComparableKey(exercise) !== options.exerciseKey) continue;
      snapshot = exercise.snapshot;
      exerciseId = exercise.exerciseId;
    }
  }

  const baseResult = {
    exerciseKey: options.exerciseKey,
    exerciseFound: snapshot !== null,
    exerciseId,
    exerciseName: snapshot?.name ?? null,
    snapshot,
    factor,
    totalCompletedWorkouts: completed.length,
    workoutsWithExercise,
    filters,
    routineOptions,
    caveats: [...BASE_CAVEATS, ...factorCaveats(factor.id)],
  } satisfies Partial<ContextExplorerResult>;

  if (!snapshot) {
    return {
      ...baseResult,
      outcome: null,
      outcomeId: null,
      supported: true,
      unsupportedReason: "No completed workouts contain this exercise yet.",
      eligibleObservations: 0,
      missingContext: 0,
      excludedWorkouts: 0,
      excludedReasons: [],
      groups: emptyGroups(factor),
      difference: null,
      differencePercent: null,
      differenceDenominatorLabel: null,
      status: "Insufficient observations",
      rows: [],
      excludedRows: [],
    };
  }

  const requestedOutcome = getOutcome(options.outcomeId);
  const defaultOutcome = getOutcome(defaultOutcomeByMetric[snapshot.metric]);
  const outcome = requestedOutcome ?? defaultOutcome;
  if (!outcome || !outcome.supportedMetrics.includes(snapshot.metric)) {
    return {
      ...baseResult,
      outcome: outcome ?? null,
      outcomeId: outcome?.id ?? null,
      supported: false,
      unsupportedReason: outcome
        ? `“${outcome.label}” is not supported for ${snapshot.name} (${snapshot.metric.replaceAll("_", " ")}). Pick an outcome that matches this exercise metric.`
        : "Choose an outcome to compare.",
      eligibleObservations: 0,
      missingContext: 0,
      excludedWorkouts: workoutsWithExercise,
      excludedReasons: [],
      groups: emptyGroups(factor),
      difference: null,
      differencePercent: null,
      differenceDenominatorLabel: null,
      status: "Insufficient observations",
      rows: [],
      excludedRows: [],
    };
  }

  const daysSincePrevious = new Map<string, number | null>();
  let previousStart: string | null = null;
  for (const workout of completed) {
    daysSincePrevious.set(
      workout.id,
      previousStart ? elapsedDaysBetween(previousStart, workout.startAt) : null,
    );
    previousStart = workout.startAt;
  }

  const excludedRows: ExcludedRow[] = [];
  const eligible: {
    workout: AnalyticsWorkout;
    value: number;
    position: number;
    workingSetCount: number;
    factorContext: FactorContext;
  }[] = [];

  function exclude(workout: AnalyticsWorkout, reason: string) {
    excludedRows.push({
      workoutId: workout.id,
      title: workout.title,
      date: workout.startAt,
      dateKey: localDateKey(workout.startAt, workout.timezone),
      timezone: workout.timezone,
      reason,
      reasonLabel: EXPLORER_EXCLUSION_LABELS[reason] ?? reason,
    });
  }

  for (const workout of completed) {
    const entries = workout.exercises.filter(
      (exercise) => exerciseComparableKey(exercise) === options.exerciseKey,
    );
    if (entries.length === 0) continue;

    if (filters.routine !== "all" && routineFilterValue(workout) !== filters.routine) {
      exclude(workout, "routine_filter");
      continue;
    }

    const positioned = entries.filter((entry) => {
      if (filters.position === "first") return entry.loggedPosition === 0;
      if (filters.position === "later") return entry.loggedPosition > 0;
      return true;
    });
    if (positioned.length === 0) {
      exclude(workout, "position_filter");
      continue;
    }

    const allWorking = positioned.flatMap((entry) => entry.sets).filter(isWorkingSet);
    if (allWorking.length === 0) {
      exclude(workout, "no_working_sets");
      continue;
    }

    let sets = allWorking;
    if (repMin !== null || repMax !== null) {
      sets = sets.filter(
        (set) =>
          set.actualReps !== null &&
          (repMin === null || set.actualReps >= repMin) &&
          (repMax === null || set.actualReps <= repMax),
      );
      if (sets.length === 0) {
        exclude(workout, "rep_range_filter");
        continue;
      }
    }
    if (rpeMin !== null || rpeMax !== null) {
      sets = sets.filter(
        (set) =>
          set.actualRpe !== null &&
          (rpeMin === null || set.actualRpe >= rpeMin) &&
          (rpeMax === null || set.actualRpe <= rpeMax),
      );
      if (sets.length === 0) {
        exclude(workout, "rpe_range_filter");
        continue;
      }
    }

    const value = outcome.compute(sets, snapshot);
    if (value === null || !Number.isFinite(value)) {
      exclude(workout, "outcome_unavailable");
      continue;
    }

    const position = Math.min(...positioned.map((entry) => entry.loggedPosition + 1));
    const context = workout.context;
    const factorContext: FactorContext = {
      sleepHours: context?.sleepHours ?? null,
      sleepQuality: context?.sleepQuality ?? null,
      energy: context?.energy ?? null,
      mealTimingMinutes: context?.mealTimingMinutes ?? null,
      mealStatus: context?.mealStatus ?? null,
      caffeineUsed: context?.caffeineUsed ?? null,
      caffeineMg: context?.caffeineMg ?? null,
      stress: context?.stress ?? null,
      hydrationFeeling: context?.hydrationFeeling ?? null,
      soreness: context?.soreness ?? null,
      workoutTimeMinutes: localTimeMinutes(workout.startAt, workout.timezone),
      exercisePosition: position,
      daysSincePreviousWorkout: daysSincePrevious.get(workout.id) ?? null,
    };
    eligible.push({ workout, value, position, workingSetCount: sets.length, factorContext });
  }

  const observations = eligible.map((item) => ({
    value: item.value,
    context: item.factorContext,
  }));
  const compared = compareGroups(observations, factor.classify) as {
    groups: { n: number; median: number | null; iqr: unknown }[];
    missing: number;
    difference: number | null;
    status: string;
  };

  const buildGroupSummary = (index: 0 | 1): ExplorerGroupSummary => {
    const group = compared.groups[index] ?? { n: 0, median: null, iqr: null };
    const iqr =
      Array.isArray(group.iqr) && group.iqr.length === 2
        ? ([Number(group.iqr[0]), Number(group.iqr[1])] as [number, number])
        : null;
    return {
      label: factor.groups[index],
      n: group.n,
      median: typeof group.median === "number" && Number.isFinite(group.median) ? group.median : null,
      iqr,
    };
  };
  const groups: [ExplorerGroupSummary, ExplorerGroupSummary] = [
    buildGroupSummary(0),
    buildGroupSummary(1),
  ];

  const difference =
    typeof compared.difference === "number" && Number.isFinite(compared.difference)
      ? compared.difference
      : null;
  const differencePercent =
    difference !== null && groups[1].median !== null && groups[1].median !== 0
      ? (difference / groups[1].median) * 100
      : null;

  const rows: ExplorerRow[] = eligible
    .map((item) => {
      const group = factor.classify(item.factorContext);
      const context = item.workout.context;
      return {
        workoutId: item.workout.id,
        title: item.workout.title,
        date: item.workout.startAt,
        dateKey: localDateKey(item.workout.startAt, item.workout.timezone),
        timezone: item.workout.timezone,
        value: item.value,
        group,
        groupLabel: group === null ? "Unknown" : factor.groups[group],
        context,
        workoutTimeMinutes: item.factorContext.workoutTimeMinutes,
        workoutTimeLabel: formatClock(item.factorContext.workoutTimeMinutes),
        exercisePosition: item.position,
        daysSincePreviousWorkout: item.factorContext.daysSincePreviousWorkout,
        routineLabel:
          item.workout.planSnapshot?.routineTitle?.trim() ||
          (item.workout.sourceRoutineId ? "Saved routine" : "Open session"),
        workingSetCountUsed: item.workingSetCount,
        source: item.workout.source,
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const reasonCounts = new Map<string, number>();
  for (const row of excludedRows) {
    reasonCounts.set(row.reason, (reasonCounts.get(row.reason) ?? 0) + 1);
  }

  return {
    ...baseResult,
    outcome,
    outcomeId: outcome.id,
    supported: true,
    unsupportedReason: null,
    eligibleObservations: eligible.length,
    missingContext: compared.missing,
    excludedWorkouts: excludedRows.length,
    excludedReasons: [...reasonCounts.entries()].map(([reason, count]) => ({
      reason,
      label: EXPLORER_EXCLUSION_LABELS[reason] ?? reason,
      count,
    })),
    groups,
    difference,
    differencePercent,
    differenceDenominatorLabel: differencePercent !== null ? groups[1].label : null,
    status: compared.status,
    rows,
    excludedRows: excludedRows.sort((a, b) => b.date.localeCompare(a.date)),
  };
}
