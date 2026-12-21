import { z } from "zod";

const nullableMetric = z.number().finite().nonnegative().nullable().optional().transform((v) => v ?? null);
const offsetDateTime = z.iso.datetime({ offset: true });

const sleepStageSchema = z.object({
  start: offsetDateTime,
  end: offsetDateTime,
  type: z.string().trim().min(1),
}).superRefine((stage, context) => {
  if (Date.parse(stage.end) <= Date.parse(stage.start)) {
    context.addIssue({ code: "custom", path: ["end"], message: "Stage end must be after its start." });
  }
});

const sleepSessionSchema = z.object({
  id: z.union([z.string(), z.number()]),
  start: offsetDateTime,
  end: offsetDateTime,
  duration_minutes: nullableMetric,
  asleep_minutes: nullableMetric,
  stage_minutes: z.record(z.string(), nullableMetric).default({}),
  stages: z.array(sleepStageSchema).default([]),
}).superRefine((session, context) => {
  if (Date.parse(session.end) <= Date.parse(session.start)) {
    context.addIssue({ code: "custom", path: ["end"], message: "Sleep end must be after its start." });
  }
});

const foodEntrySchema = z.object({
  meal: z.string().nullable().optional().transform((v) => v ?? null),
  name: z.string().trim().min(1),
  quantity: z.string().nullable().optional().transform((v) => v ?? null),
  logged_time: z.string().nullable().optional().transform((v) => v ?? null),
  energy_kcal: nullableMetric,
  protein_g: nullableMetric,
  carbs_g: nullableMetric,
  sugar_g: nullableMetric,
  fat_g: nullableMetric,
  saturated_fat_g: nullableMetric,
  trans_fat_g: nullableMetric,
  cholesterol_mg: nullableMetric,
  fiber_g: nullableMetric,
  sodium_mg: nullableMetric,
  calcium_g: nullableMetric,
  phe_mg: nullableMetric,
});

const nutritionSchema = z.object({
  logged_food_entries: z.number().int().nonnegative().nullable().optional().transform((v) => v ?? null),
  energy_kcal: nullableMetric,
  water_logged_l: nullableMetric,
  protein_g: nullableMetric,
  carbs_g: nullableMetric,
  sugar_g: nullableMetric,
  fat_g: nullableMetric,
  saturated_fat_g: nullableMetric,
  trans_fat_g: nullableMetric,
  cholesterol_mg: nullableMetric,
  fiber_g: nullableMetric,
  sodium_mg: nullableMetric,
  calcium_g: nullableMetric,
  phe_mg: nullableMetric,
  food_entries: z.array(foodEntrySchema).default([]),
  macro_field_coverage: z.record(z.string(), z.number().int().nonnegative()).default({}),
});

const workoutSetSchema = z.object({
  exercise_title: z.string().trim().min(1),
  set_index: z.number().int().nonnegative(),
  set_type: z.enum(["normal", "warmup", "drop", "failure"]),
  weight_kg: nullableMetric,
  reps: nullableMetric,
  distance_km: nullableMetric,
  duration_seconds: nullableMetric,
  rpe: nullableMetric,
  exercise_notes: z.string().nullable().optional().transform((v) => v ?? null),
  superset_id: z.union([z.string(), z.number()]).nullable().optional().transform((v) => v ?? null),
});

const workoutSchema = z.object({
  title: z.string().trim().min(1),
  start: offsetDateTime,
  end: offsetDateTime.nullable().optional().transform((v) => v ?? null),
  duration_minutes: nullableMetric,
  sets: z.array(workoutSetSchema),
}).superRefine((workout, context) => {
  if (workout.end && Date.parse(workout.end) <= Date.parse(workout.start)) {
    context.addIssue({ code: "custom", path: ["end"], message: "Workout end must be after its start." });
  }
});

const daySchema = z.object({
  date: z.iso.date(),
  sleep: z.object({ sessions: z.array(sleepSessionSchema).default([]) }).nullable().optional().transform((v) => v ?? null),
  nutrition: nutritionSchema.nullable().optional().transform((v) => v ?? null),
  steps: z.object({
    mi_fitness: z.number().finite().nonnegative().nullable().optional().transform((v) => v ?? null),
    phone_separate: z.number().finite().nonnegative().nullable().optional().transform((v) => v ?? null),
  }).nullable().optional().transform((v) => v ?? null),
  workouts: z.array(workoutSchema).default([]),
  weight_kg: nullableMetric,
});

const datasetSchema = z.object({
  schema_version: z.union([z.string(), z.number()]),
  period: z.object({
    start: z.iso.date(),
    end: z.iso.date(),
    inclusive: z.boolean(),
    timezone: z.string().trim().min(1),
  }),
  sources: z.array(z.string().trim().min(1)),
  methodology: z.record(z.string(), z.string().nullable()),
  days: z.array(daySchema).min(1),
}).superRefine((dataset, context) => {
  if (
    dataset.schema_version !== 1 &&
    dataset.schema_version !== "1" &&
    dataset.schema_version !== "1.0"
  ) {
    context.addIssue({ code: "custom", path: ["schema_version"], message: "Only multisource schema version 1 is supported." });
  }
  if (dataset.period.start > dataset.period.end) {
    context.addIssue({ code: "custom", path: ["period", "end"], message: "Period end must not be before period start." });
  }
  if (!dataset.period.inclusive && dataset.period.start === dataset.period.end) {
    context.addIssue({ code: "custom", path: ["period"], message: "An exclusive period must contain at least one calendar day." });
  }
  try {
    new Intl.DateTimeFormat("en", { timeZone: dataset.period.timezone });
  } catch {
    context.addIssue({ code: "custom", path: ["period", "timezone"], message: "Timezone must be a valid IANA timezone." });
  }
  const expectedStart = dataset.period.start;
  const expectedEnd = dataset.period.end;
  if (dataset.days.some((day) =>
    day.date < expectedStart ||
    (dataset.period.inclusive ? day.date > expectedEnd : day.date >= expectedEnd),
  )) {
    context.addIssue({ code: "custom", path: ["days"], message: "Day records must fall within the declared period." });
  }
});

export type SleepStage = z.infer<typeof sleepStageSchema>;
export type SleepSession = z.infer<typeof sleepSessionSchema>;
export type FoodEntry = z.infer<typeof foodEntrySchema>;
export type NutritionDay = z.infer<typeof nutritionSchema>;
export type WorkoutSet = z.infer<typeof workoutSetSchema>;
export type ImportedDay = z.infer<typeof daySchema>;
export type MultisourceDataset = z.infer<typeof datasetSchema>;

export interface ImportDiagnostics {
  dayCount: number;
  workoutCount: number;
  setCount: number;
  workingSetCount: number;
  warmupSetCount: number;
  foodEntryCount: number;
  miFitnessSteps: number | null;
  phoneSeparateDays: number;
  validSleepDays: number;
  sleepSessionCount: number;
  bodyweightCount: number;
  duplicateDates: string[];
  duplicateDateFieldConflicts: string[];
  duplicateWorkoutKeys: string[];
  duplicateWorkoutMetadataConflicts: string[];
  duplicateWorkoutSetKeys: string[];
  duplicateWorkoutSetConflicts: string[];
  duplicateSleepIntervals: string[];
  overlappingSleepSessionsCollapsed: number;
  duplicateFoodCandidates: number;
  nutritionEnergyRoundingDays: number;
  maxNutritionEnergyRoundingDifferenceKcal: number | null;
  warnings: string[];
}

export type DatasetParseResult =
  | { ok: true; dataset: MultisourceDataset; diagnostics: ImportDiagnostics }
  | { ok: false; issues: { path: string; message: string }[] };

function localDate(timestamp: string, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(timestamp));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function firstKnown<T>(first: T | null | undefined, second: T | null | undefined): T | null {
  return first !== null && first !== undefined ? first : second ?? null;
}

type ImportedWorkout = ImportedDay["workouts"][number];

function workoutRecordKey(workout: ImportedWorkout): string {
  return `${workout.title.trim().toLowerCase()}|${new Date(workout.start).toISOString()}`;
}

function workoutSetKey(set: WorkoutSet): string {
  return `${set.exercise_title.trim().toLowerCase()}|${set.set_index}`;
}

function workoutSetHasConflict(first: WorkoutSet, next: WorkoutSet): boolean {
  const fields: (keyof WorkoutSet)[] = [
    "set_type",
    "weight_kg",
    "reps",
    "distance_km",
    "duration_seconds",
    "rpe",
    "exercise_notes",
    "superset_id",
  ];
  return fields.some((field) => {
    const firstValue = first[field];
    const nextValue = next[field];
    return firstValue !== null &&
      firstValue !== undefined &&
      nextValue !== null &&
      nextValue !== undefined &&
      firstValue !== nextValue;
  });
}

function mergeWorkoutSet(first: WorkoutSet, next: WorkoutSet): WorkoutSet {
  return {
    ...first,
    weight_kg: firstKnown(first.weight_kg, next.weight_kg),
    reps: firstKnown(first.reps, next.reps),
    distance_km: firstKnown(first.distance_km, next.distance_km),
    duration_seconds: firstKnown(first.duration_seconds, next.duration_seconds),
    rpe: firstKnown(first.rpe, next.rpe),
    exercise_notes: firstKnown(first.exercise_notes, next.exercise_notes),
    superset_id: firstKnown(first.superset_id, next.superset_id),
  };
}

function mergeWorkoutSets(...groups: WorkoutSet[][]): WorkoutSet[] {
  const merged: WorkoutSet[] = [];
  const indexByKey = new Map<string, number>();
  for (const group of groups) {
    for (const set of group) {
      const key = workoutSetKey(set);
      const index = indexByKey.get(key);
      if (index === undefined) {
        indexByKey.set(key, merged.length);
        merged.push(set);
      } else {
        merged[index] = mergeWorkoutSet(merged[index], set);
      }
    }
  }
  return merged;
}

function mergeWorkoutRecord(first: ImportedWorkout, next: ImportedWorkout): ImportedWorkout {
  return {
    ...first,
    end: firstKnown(first.end, next.end),
    duration_minutes: firstKnown(first.duration_minutes, next.duration_minutes),
    sets: mergeWorkoutSets(first.sets, next.sets),
  };
}

const nutritionScalarFields = [
  "logged_food_entries",
  "energy_kcal",
  "water_logged_l",
  "protein_g",
  "carbs_g",
  "sugar_g",
  "fat_g",
  "saturated_fat_g",
  "trans_fat_g",
  "cholesterol_mg",
  "fiber_g",
  "sodium_mg",
  "calcium_g",
  "phe_mg",
] as const;

function mergeNutrition(first: NutritionDay | null, second: NutritionDay | null): NutritionDay | null {
  if (!first) return second;
  if (!second) return first;
  const scalarFields = Object.fromEntries(
    nutritionScalarFields.map((field) => [field, firstKnown(first[field], second[field])]),
  ) as Pick<NutritionDay, (typeof nutritionScalarFields)[number]>;
  return {
    ...first,
    ...second,
    ...scalarFields,
    food_entries: [...first.food_entries, ...second.food_entries],
    macro_field_coverage: { ...second.macro_field_coverage, ...first.macro_field_coverage },
  };
}

function mergeImportedDay(first: ImportedDay, next: ImportedDay): ImportedDay {
  const sleepSessions = [...(first.sleep?.sessions ?? []), ...(next.sleep?.sessions ?? [])];
  return {
    date: first.date,
    sleep: sleepSessions.length ? { sessions: sleepSessions } : null,
    nutrition: mergeNutrition(first.nutrition, next.nutrition),
    steps: first.steps || next.steps
      ? {
          mi_fitness: firstKnown(first.steps?.mi_fitness, next.steps?.mi_fitness),
          phone_separate: firstKnown(first.steps?.phone_separate, next.steps?.phone_separate),
        }
      : null,
    workouts: [...first.workouts, ...next.workouts],
    weight_kg: firstKnown(first.weight_kg, next.weight_kg),
  };
}

function diagnosticSummary(dataset: MultisourceDataset): ImportDiagnostics {
  const dateCounts = new Map<string, number>();
  const rowsByDate = new Map<string, ImportedDay[]>();
  const workoutKeys = new Map<string, number>();
  const workoutMetadataByKey = new Map<string, { end: string | null; duration: number | null }>();
  const duplicateWorkoutMetadataConflicts = new Set<string>();
  const workoutSetByKey = new Map<string, Map<string, WorkoutSet>>();
  const duplicateWorkoutSetKeys = new Set<string>();
  const duplicateWorkoutSetConflicts = new Set<string>();
  const sleepKeys = new Map<string, number>();
  const foodKeys = new Set<string>();
  let duplicateFoodCandidates = 0;
  let workoutCount = 0;
  let setCount = 0;
  let workingSetCount = 0;
  let warmupSetCount = 0;
  let foodEntryCount = 0;
  let miFitnessSteps = 0;
  let hasMiFitnessSteps = false;
  let phoneSeparateDays = 0;
  const validSleepDates = new Set<string>();
  let sleepSessionCount = 0;
  let bodyweightCount = 0;
  let nutritionEnergyRoundingDays = 0;
  let maxNutritionEnergyRoundingDifferenceKcal: number | null = null;
  const allSleepSessions: SleepSession[] = [];

  for (const day of dataset.days) {
    dateCounts.set(day.date, (dateCounts.get(day.date) ?? 0) + 1);
    rowsByDate.set(day.date, [...(rowsByDate.get(day.date) ?? []), day]);
    workoutCount += day.workouts.length;
    for (const workout of day.workouts) {
      const key = workoutRecordKey(workout);
      workoutKeys.set(key, (workoutKeys.get(key) ?? 0) + 1);
      const metadata = workoutMetadataByKey.get(key);
      if (metadata) {
        const sameEndInstant = metadata.end === null || workout.end === null
          ? true
          : Date.parse(metadata.end) === Date.parse(workout.end);
        if (!sameEndInstant) duplicateWorkoutMetadataConflicts.add(`${key}:end`);
        if (
          metadata.duration !== null &&
          workout.duration_minutes !== null &&
          metadata.duration !== workout.duration_minutes
        ) duplicateWorkoutMetadataConflicts.add(`${key}:duration_minutes`);
        workoutMetadataByKey.set(key, {
          end: firstKnown(metadata.end, workout.end),
          duration: firstKnown(metadata.duration, workout.duration_minutes),
        });
      } else {
        workoutMetadataByKey.set(key, { end: workout.end, duration: workout.duration_minutes });
      }
      const knownSets = workoutSetByKey.get(key) ?? new Map<string, WorkoutSet>();
      for (const set of workout.sets) {
        const setKey = workoutSetKey(set);
        const existing = knownSets.get(setKey);
        if (existing !== undefined) {
          duplicateWorkoutSetKeys.add(`${key}|${setKey}`);
          if (workoutSetHasConflict(existing, set)) {
            duplicateWorkoutSetConflicts.add(`${key}|${setKey}`);
          }
          knownSets.set(setKey, mergeWorkoutSet(existing, set));
        } else {
          knownSets.set(setKey, set);
        }
      }
      workoutSetByKey.set(key, knownSets);
      setCount += workout.sets.length;
      workingSetCount += workout.sets.filter((set) => set.set_type !== "warmup").length;
      warmupSetCount += workout.sets.filter((set) => set.set_type === "warmup").length;
    }

    if (day.nutrition) {
      foodEntryCount += day.nutrition.food_entries.length;
      if (
        day.nutrition.energy_kcal !== null &&
        day.nutrition.food_entries.length > 0 &&
        day.nutrition.food_entries.every((food) => food.energy_kcal !== null)
      ) {
        const itemSum = day.nutrition.food_entries.reduce((sum, food) => sum + (food.energy_kcal ?? 0), 0);
        const difference = Math.abs(day.nutrition.energy_kcal - itemSum);
        maxNutritionEnergyRoundingDifferenceKcal = Math.max(maxNutritionEnergyRoundingDifferenceKcal ?? 0, difference);
        if (difference > 1) nutritionEnergyRoundingDays += 1;
      }
      for (const food of day.nutrition.food_entries) {
        const key = [
          day.date,
          food.name.trim().toLowerCase(),
          food.quantity ?? "",
          food.meal ?? "",
          food.energy_kcal ?? "",
        ].join("|");
        if (foodKeys.has(key)) duplicateFoodCandidates += 1;
        foodKeys.add(key);
      }
    }
    if (day.steps?.mi_fitness !== null && day.steps?.mi_fitness !== undefined) {
      miFitnessSteps += day.steps.mi_fitness;
      hasMiFitnessSteps = true;
    }
    if (day.steps?.phone_separate !== null && day.steps?.phone_separate !== undefined) {
      phoneSeparateDays += 1;
    }
    const sessions = day.sleep?.sessions ?? [];
    sleepSessionCount += sessions.length;
    allSleepSessions.push(...sessions);
    for (const session of sessions) {
      const key = `${session.id}|${new Date(session.start).toISOString()}|${new Date(session.end).toISOString()}`;
      sleepKeys.set(key, (sleepKeys.get(key) ?? 0) + 1);
    }
    if (day.weight_kg !== null) bodyweightCount += 1;
  }

  for (const session of mergeIntervals(allSleepSessions)) {
    if (session.asleep_minutes === null) continue;
    const wakeDate = localDate(session.end, dataset.period.timezone);
    if (
      wakeDate >= dataset.period.start &&
      (dataset.period.inclusive ? wakeDate <= dataset.period.end : wakeDate < dataset.period.end)
    ) {
      validSleepDates.add(wakeDate);
    }
  }

  const duplicateDates = [...dateCounts].filter(([, count]) => count > 1).map(([date]) => date);
  const duplicateDateFieldConflicts: string[] = [];
  for (const date of duplicateDates) {
    const rows = rowsByDate.get(date) ?? [];
    const fields: [string, (day: ImportedDay) => number | null][] = nutritionScalarFields.map((field) => [
      `nutrition.${field}`,
      (day) => day.nutrition?.[field] ?? null,
    ]);
    fields.push(
      ["steps.mi_fitness", (day) => day.steps?.mi_fitness ?? null],
      ["steps.phone_separate", (day) => day.steps?.phone_separate ?? null],
      ["weight_kg", (day) => day.weight_kg],
    );
    for (const [field, getValue] of fields) {
      if (new Set(rows.map(getValue).filter((value): value is number => value !== null)).size > 1) {
        duplicateDateFieldConflicts.push(`${date}:${field}`);
      }
    }
    const coverageFields = new Set(rows.flatMap((day) => Object.keys(day.nutrition?.macro_field_coverage ?? {})));
    for (const coverageField of coverageFields) {
      const values = rows
        .map((day) => day.nutrition?.macro_field_coverage[coverageField])
        .filter((value): value is number => value !== undefined);
      if (new Set(values).size > 1) {
        duplicateDateFieldConflicts.push(`${date}:nutrition.macro_field_coverage.${coverageField}`);
      }
    }
  }
  const duplicateWorkoutKeys = [...workoutKeys].filter(([, count]) => count > 1).map(([key]) => key);
  const duplicateSleepIntervals = [...sleepKeys].filter(([, count]) => count > 1).map(([key]) => key);
  const overlappingSleepSessionsCollapsed = allSleepSessions.length - mergeIntervals(allSleepSessions).length;
  const warnings: string[] = [];
  if (duplicateDates.length) warnings.push(`${duplicateDates.length} duplicate calendar date(s) found; rows are merged, first known aggregate values win on conflicts, and all workouts/sleep/food entries are preserved.`);
  if (duplicateDateFieldConflicts.length) warnings.push(`${duplicateDateFieldConflicts.length} conflicting aggregate value(s) exist on duplicate dates; the first known value is retained. Review the conflict paths in diagnostics.`);
  if (duplicateWorkoutKeys.length) warnings.push(`${duplicateWorkoutKeys.length} duplicate workout key(s) found; the timeline keeps one normalized-title/exact-start record.`);
  if (duplicateWorkoutMetadataConflicts.size) warnings.push(`${duplicateWorkoutMetadataConflicts.size} conflicting end-time or duration value(s) exist on duplicate workouts; the first known value is retained.`);
  if (duplicateWorkoutSetKeys.size) warnings.push(`${duplicateWorkoutSetKeys.size} repeated set key(s) occur within duplicate workout records; matching sets are merged and conflicting known values keep the first record.`);
  if (duplicateSleepIntervals.length) warnings.push(`${duplicateSleepIntervals.length} duplicate sleep interval(s) found; exact duplicate intervals are counted once.`);
  if (overlappingSleepSessionsCollapsed) warnings.push(`${overlappingSleepSessionsCollapsed} overlapping or duplicate sleep session(s) were collapsed; classified sessions take precedence, then the longest sleep duration.`);
  if (duplicateFoodCandidates) warnings.push(`${duplicateFoodCandidates} possible duplicate food entries found; entries are preserved because identical foods may be intentional.`);
  if (nutritionEnergyRoundingDays) {
    warnings.push(`Daily energy differs from fully recorded food-entry sums by more than 1 kcal on ${nutritionEnergyRoundingDays} day(s) (maximum ${maxNutritionEnergyRoundingDifferenceKcal?.toFixed(1)} kcal); daily totals are retained because entry values are rounded.`);
  }
  if (phoneSeparateDays) warnings.push(`A separate phone step source exists on ${phoneSeparateDays} day(s); it is not added to Mi Fitness totals.`);
  return {
    dayCount: new Set(dataset.days.map((day) => day.date)).size,
    workoutCount,
    setCount,
    workingSetCount,
    warmupSetCount,
    foodEntryCount,
    miFitnessSteps: hasMiFitnessSteps ? miFitnessSteps : null,
    phoneSeparateDays,
    validSleepDays: validSleepDates.size,
    sleepSessionCount,
    bodyweightCount,
    duplicateDates,
    duplicateDateFieldConflicts,
    duplicateWorkoutKeys,
    duplicateWorkoutMetadataConflicts: [...duplicateWorkoutMetadataConflicts],
    duplicateWorkoutSetKeys: [...duplicateWorkoutSetKeys],
    duplicateWorkoutSetConflicts: [...duplicateWorkoutSetConflicts],
    duplicateSleepIntervals,
    overlappingSleepSessionsCollapsed,
    duplicateFoodCandidates,
    nutritionEnergyRoundingDays,
    maxNutritionEnergyRoundingDifferenceKcal,
    warnings,
  };
}

/** Validates the local multisource interchange document without mutating it. */
export function parseMultisourceDataset(raw: unknown): DatasetParseResult {
  const parsed = datasetSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.map(String).join("."),
        message: issue.message,
      })),
    };
  }
  return { ok: true, dataset: parsed.data, diagnostics: diagnosticSummary(parsed.data) };
}

export interface UnifiedSet extends WorkoutSet {
  source: string;
}

export interface UnifiedWorkout {
  id: string;
  date: string;
  title: string;
  start: string;
  end: string | null;
  durationMinutes: number | null;
  timezone: string;
  source: string;
  sets: UnifiedSet[];
}

export interface UnifiedSleepSession extends SleepSession {
  wakeDate: string;
  source: string;
}

export interface DailyTimelineDay {
  date: string;
  nutrition: NutritionDay | null;
  nutritionSource: string | null;
  steps: { miFitness: number | null; phoneSeparate: number | null; source: string | null };
  sleep: UnifiedSleepSession[];
  weightKg: number | null;
  weightSource: string | null;
  workouts: UnifiedWorkout[];
  workoutDay: boolean;
  rolling: {
    energyKcal7d: number | null;
    proteinG7d: number | null;
    steps7d: number | null;
    sleepMinutes7d: number | null;
    weightKg7d: number | null;
  };
}

function mergeIntervals<T extends {
  start: string;
  end: string;
  asleep_minutes: number | null;
  stages: SleepStage[];
  stage_minutes?: Record<string, number | null | undefined>;
}>(
  sessions: T[],
): T[] {
  const sorted = [...sessions].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const kept: T[] = [];
  for (let index = 0; index < sorted.length;) {
    let groupEnd = Date.parse(sorted[index].end);
    const group = [sorted[index]];
    let next = index + 1;
    while (next < sorted.length && Date.parse(sorted[next].start) < groupEnd) {
      group.push(sorted[next]);
      groupEnd = Math.max(groupEnd, Date.parse(sorted[next].end));
      next += 1;
    }
    const classified = group.filter((session) =>
      session.stages.length > 0 ||
      Object.values(session.stage_minutes ?? {}).some((minutes) => minutes !== null && minutes !== undefined),
    );
    const candidates = classified.length ? classified : group;
    candidates.sort((a, b) => (b.asleep_minutes ?? 0) - (a.asleep_minutes ?? 0));
    kept.push(candidates[0]);
    index = next;
  }
  return kept;
}

function meanKnown(values: (number | null)[]): number | null {
  const known = values.filter((value): value is number => value !== null && Number.isFinite(value));
  return known.length
    ? known.reduce((sum, value) => sum + value / known.length, 0)
    : null;
}

function sumComplete(values: (number | null)[]): number | null {
  if (!values.length || values.some((value) => value === null || !Number.isFinite(value))) return null;
  let total = 0;
  for (const value of values) {
    total += value!;
    if (!Number.isFinite(total)) return null;
  }
  return total;
}

function sumWorkingVolume(sets: WorkoutSet[]): number | null {
  let total = 0;
  let hasKnownVolume = false;
  for (const set of sets) {
    if (set.weight_kg === null || set.reps === null) continue;
    const volume = set.weight_kg * set.reps;
    if (!Number.isFinite(volume)) return null;
    total += volume;
    if (!Number.isFinite(total)) return null;
    hasKnownVolume = true;
  }
  return hasKnownVolume ? total : null;
}

function maximum(values: number[]): number | null {
  if (!values.length) return null;
  return values.reduce((best, value) => Math.max(best, value), -Infinity);
}

function emptyImportedDay(date: string): ImportedDay {
  return {
    date,
    sleep: null,
    nutrition: null,
    steps: null,
    workouts: [],
    weight_kg: null,
  };
}

/** Joins all sources by local calendar day, assigning each sleep session to its local wake date. */
export function buildDailyTimeline(dataset: MultisourceDataset): DailyTimelineDay[] {
  const sourceFor = (patterns: RegExp[], fallback: string) =>
    patterns
      .map((pattern) => dataset.sources.find((source) => pattern.test(source)))
      .find((source) => source !== undefined) ?? fallback;
  const workoutSource = sourceFor([/hevy/i, /workout/i], "Workout export");
  const nutritionSource = sourceFor([/kalorick/i, /nutrition/i, /food/i], "Nutrition export");
  const sleepSource = sourceFor([/sleep/i, /mi fitness/i, /health connect/i], "Sleep export");
  const stepsSource = sourceFor([/mi fitness/i, /^(?!.*phone).*steps?/i], "Mi Fitness");
  const weightSource = sourceFor([/bodyweight/i, /weight/i, /health connect/i], "Bodyweight export");
  const dayByDate = new Map<string, ImportedDay>();
  for (const day of dataset.days) {
    const previous = dayByDate.get(day.date);
    dayByDate.set(day.date, previous ? mergeImportedDay(previous, day) : day);
  }
  const workoutByKey = new Map<string, UnifiedWorkout>();
  const allSleep: SleepSession[] = [];

  // Keep the source row order while folding duplicate workout records so
  // first-known conflict resolution is stable even when duplicate dates are
  // merged into a different calendar-day map entry.
  for (const day of dataset.days) {
    for (const workout of day.workouts) {
      const id = workoutRecordKey(workout);
      const existing = workoutByKey.get(id);
      if (existing) {
        const merged = mergeWorkoutRecord(
          {
            title: existing.title,
            start: existing.start,
            end: existing.end,
            duration_minutes: existing.durationMinutes,
            sets: existing.sets,
          },
          workout,
        );
        workoutByKey.set(id, {
          ...existing,
          end: merged.end,
          durationMinutes: merged.duration_minutes ??
            (merged.end ? (Date.parse(merged.end) - Date.parse(merged.start)) / 60_000 : null),
          sets: merged.sets.map((set) => ({ ...set, source: workoutSource })),
        });
        continue;
      }
      workoutByKey.set(id, {
        id,
        date: localDate(workout.start, dataset.period.timezone),
        title: workout.title,
        start: workout.start,
        end: workout.end,
        durationMinutes: workout.duration_minutes ??
          (workout.end ? (Date.parse(workout.end) - Date.parse(workout.start)) / 60_000 : null),
        timezone: dataset.period.timezone,
        source: workoutSource,
        sets: mergeWorkoutSets(workout.sets).map((set) => ({ ...set, source: workoutSource })),
      });
    }
    allSleep.push(...(day.sleep?.sessions ?? []));
  }
  const uniqueSleep = mergeIntervals(allSleep);
  const sleepByWakeDate = new Map<string, UnifiedSleepSession[]>();
  for (const session of uniqueSleep) {
    const wakeDate = localDate(session.end, dataset.period.timezone);
    const list = sleepByWakeDate.get(wakeDate) ?? [];
    if (!list.some((entry) => entry.id === session.id && entry.start === session.start && entry.end === session.end)) {
      list.push({ ...session, wakeDate, source: sleepSource });
    }
    sleepByWakeDate.set(wakeDate, list);
  }

  const workoutsByDate = new Map<string, UnifiedWorkout[]>();
  for (const workout of workoutByKey.values()) {
    const list = workoutsByDate.get(workout.date) ?? [];
    list.push(workout);
    workoutsByDate.set(workout.date, list);
  }
  const dates: string[] = [];
  for (let cursor = Date.parse(`${dataset.period.start}T00:00:00Z`); cursor <= Date.parse(`${dataset.period.end}T00:00:00Z`); cursor += 86_400_000) {
    dates.push(new Date(cursor).toISOString().slice(0, 10));
  }
  if (!dataset.period.inclusive && dates.length) dates.pop();
  return dates.map((date, index) => {
    const sourceDay = dayByDate.get(date) ?? emptyImportedDay(date);
    const workouts = (workoutsByDate.get(date) ?? []).sort(
      (a, b) => Date.parse(a.start) - Date.parse(b.start),
    );
    const windowDates = dates.slice(Math.max(0, index - 6), index + 1);
    const windowRows = windowDates.map((windowDate) => dayByDate.get(windowDate) ?? emptyImportedDay(windowDate));
    const sleepWindow = windowDates.map((windowDate) =>
      sumComplete((sleepByWakeDate.get(windowDate) ?? []).map((session) => session.asleep_minutes)),
    );
    const weightWindow = windowRows.map((row) => row.weight_kg);
    return {
      date,
      nutrition: sourceDay.nutrition,
      nutritionSource: sourceDay.nutrition === null
        ? null
        : nutritionSource,
      steps: {
        miFitness: sourceDay.steps?.mi_fitness ?? null,
        phoneSeparate: sourceDay.steps?.phone_separate ?? null,
        source: sourceDay.steps?.mi_fitness !== null && sourceDay.steps?.mi_fitness !== undefined ? stepsSource : null,
      },
      sleep: sleepByWakeDate.get(date) ?? [],
      weightKg: sourceDay.weight_kg,
      weightSource: sourceDay.weight_kg === null ? null : weightSource,
      workouts,
      workoutDay: workouts.length > 0,
      rolling: {
        energyKcal7d: meanKnown(windowRows.map((row) => row.nutrition?.energy_kcal ?? null)),
        proteinG7d: meanKnown(windowRows.map((row) => row.nutrition?.protein_g ?? null)),
        steps7d: meanKnown(windowRows.map((row) => row.steps?.mi_fitness ?? null)),
        sleepMinutes7d: meanKnown(sleepWindow),
        weightKg7d: meanKnown(weightWindow),
      },
    };
  });
}

export interface ExerciseWorkoutMetric {
  workoutId: string;
  title: string;
  date: string;
  durationMinutes: number | null;
  workingSetCount: number;
  warmupSetCount: number;
  volumeKg: number | null;
  maxWorkingLoadKg: number | null;
  e1rmKg: number | null;
  actualSingleKg: number | null;
}

export interface ExerciseAnalytics {
  name: string;
  workoutCount: number;
  workingSetCount: number;
  warmupSetCount: number;
  frequencyPerWeek: number;
  personalBestE1rmKg: number | null;
  personalBestSingleKg: number | null;
  observations: ExerciseWorkoutMetric[];
  overload: { date: string; e1rmKg: number | null; volumeKg: number | null; loadKg: number | null; reps: number | null }[];
}

/** Working-set metrics are per workout/exercise; warm-ups are counted only as exclusions. */
export function buildExerciseAnalytics(timeline: DailyTimelineDay[]): ExerciseAnalytics[] {
  const byExercise = new Map<string, { workout: UnifiedWorkout; sets: UnifiedSet[] }[]>();
  for (const day of timeline) {
    for (const workout of day.workouts) {
      const grouped = new Map<string, UnifiedSet[]>();
      for (const set of workout.sets) {
        const current = grouped.get(set.exercise_title) ?? [];
        current.push(set);
        grouped.set(set.exercise_title, current);
      }
      for (const [name, sets] of grouped) {
        const entries = byExercise.get(name) ?? [];
        entries.push({ workout, sets });
        byExercise.set(name, entries);
      }
    }
  }

  return [...byExercise].map(([name, entries]) => {
    const observations = entries.map(({ workout, sets }): ExerciseWorkoutMetric => {
      const working = sets.filter((set) => set.set_type !== "warmup");
      const loadedWorking = working.filter((set) => set.weight_kg !== null);
      const validWeighted = working.filter((set) => set.weight_kg !== null && set.reps !== null && set.reps > 0);
      const e1rm = validWeighted
        .filter((set) => set.reps! >= 1 && set.reps! <= 10)
        .map((set) => set.weight_kg! * (1 + set.reps! / 30));
      const finiteE1rm = e1rm.filter(Number.isFinite);
      const singles = validWeighted.filter((set) => set.reps === 1).map((set) => set.weight_kg!);
      return {
        workoutId: workout.id,
        title: workout.title,
        date: workout.date,
        durationMinutes: workout.durationMinutes,
        workingSetCount: working.length,
        warmupSetCount: sets.filter((set) => set.set_type === "warmup").length,
        volumeKg: sumWorkingVolume(working),
        maxWorkingLoadKg: maximum(loadedWorking.map((set) => set.weight_kg!)),
        e1rmKg: maximum(finiteE1rm),
        actualSingleKg: maximum(singles),
      };
    }).sort((a, b) => a.date.localeCompare(b.date));
    const observationByWorkout = new Map(observations.map((observation) => [observation.workoutId, observation]));
    const allSets = entries.flatMap((entry) => entry.sets);
    const observedRangeWeeks = timeline.length / 7;
    const bestE1rm = observations.map((entry) => entry.e1rmKg).filter((value): value is number => value !== null);
    const bestSingles = observations.map((entry) => entry.actualSingleKg).filter((value): value is number => value !== null);
    const overload = entries.map(({ workout, sets }) => {
      const working = sets.filter((set) => set.set_type !== "warmup");
      const loaded = working.filter((set) => set.weight_kg !== null);
      const best = loaded.reduce<UnifiedSet | null>((currentBest, set) => {
        if (!currentBest) return set;
        if (set.weight_kg! > currentBest.weight_kg!) return set;
        if (set.weight_kg === currentBest.weight_kg && (set.reps ?? 0) > (currentBest.reps ?? 0)) return set;
        return currentBest;
      }, null);
      return {
        date: workout.date,
        e1rmKg: observationByWorkout.get(workout.id)?.e1rmKg ?? null,
        volumeKg: observationByWorkout.get(workout.id)?.volumeKg ?? null,
        loadKg: best?.weight_kg ?? null,
        reps: best?.reps ?? null,
      };
    });
    return {
      name,
      workoutCount: entries.length,
      workingSetCount: observations.reduce((sum, entry) => sum + entry.workingSetCount, 0),
      warmupSetCount: allSets.filter((set) => set.set_type === "warmup").length,
      frequencyPerWeek: observedRangeWeeks ? entries.length / observedRangeWeeks : 0,
      personalBestE1rmKg: maximum(bestE1rm),
      personalBestSingleKg: maximum(bestSingles),
      observations,
      overload,
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

export type RelationshipFeature =
  | "sleep_minutes"
  | "sleep_deep_minutes"
  | "sleep_rem_minutes"
  | "sleep_light_minutes"
  | "steps"
  | "energy_kcal"
  | "protein_g"
  | "carbs_g"
  | "fat_g"
  | "bodyweight_kg";

export interface CorrelationResult {
  feature: RelationshipFeature;
  lagDays: number;
  windowDays: number | null;
  n: number;
  missing: number;
  pearson: number | null;
  spearman: number | null;
  timeAdjustedPearson: number | null;
  confidence95: [number, number] | null;
  effectSize: "negligible" | "small" | "moderate" | "large" | "unavailable";
  warnings: string[];
  pairs: { workoutId: string; date: string; x: number; y: number; dayOffset: number }[];
}

function pearson(x: number[], y: number[]): number | null {
  if (x.length < 2 || x.length !== y.length) return null;
  const scale = (values: number[]) =>
    values.reduce((maximum, value) => Math.max(maximum, Math.abs(value)), 0);
  const xScale = scale(x);
  const yScale = scale(y);
  if (xScale === 0 || yScale === 0) return null;
  const normalizedX = x.map((value) => value / xScale);
  const normalizedY = y.map((value) => value / yScale);
  const mx = meanKnown(normalizedX)!;
  const my = meanKnown(normalizedY)!;
  let xy = 0;
  let xx = 0;
  let yy = 0;
  for (let i = 0; i < x.length; i += 1) {
    const dx = normalizedX[i] - mx;
    const dy = normalizedY[i] - my;
    xy += dx * dy;
    xx += dx * dx;
    yy += dy * dy;
  }
  return xx === 0 || yy === 0 ? null : Math.max(-1, Math.min(1, xy / Math.sqrt(xx * yy)));
}

function averageRanks(values: number[]): number[] {
  const sorted = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value);
  const ranks = Array(values.length);
  for (let i = 0; i < sorted.length;) {
    let end = i + 1;
    while (end < sorted.length && sorted[end].value === sorted[i].value) end += 1;
    const rank = ((i + 1) + end) / 2;
    for (let j = i; j < end; j += 1) ranks[sorted[j].index] = rank;
    i = end;
  }
  return ranks;
}

function residualize(values: number[], time: number[]): number[] {
  const scale = values.reduce((maximum, value) => Math.max(maximum, Math.abs(value)), 0) || 1;
  const normalized = values.map((value) => value / scale);
  const meanTime = meanKnown(time)!;
  const meanValue = meanKnown(normalized)!;
  const numerator = time.reduce((sum, value, index) => sum + (value - meanTime) * (normalized[index] - meanValue), 0);
  const denominator = time.reduce((sum, value) => sum + (value - meanTime) ** 2, 0);
  const slope = denominator ? numerator / denominator : 0;
  return normalized.map((value, index) => value - (meanValue + slope * (time[index] - meanTime)));
}

function fisherInterval(r: number | null, n: number): [number, number] | null {
  if (r === null || n < 4 || Math.abs(r) >= 1 - 1e-12) return null;
  const z = 0.5 * Math.log((1 + r) / (1 - r));
  const margin = 1.96 / Math.sqrt(n - 3);
  const inverse = (value: number) => (Math.exp(2 * value) - 1) / (Math.exp(2 * value) + 1);
  return [inverse(z - margin), inverse(z + margin)];
}

function canonicalSleepStage(value: string): string | null {
  const stage = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (["deep", "deep_sleep", "sleep_deep", "asleep_deep"].includes(stage)) return "deep";
  if (["rem", "rem_sleep", "sleep_rem", "asleep_rem"].includes(stage)) return "rem";
  if (["light", "light_sleep", "sleep_light", "asleep_light"].includes(stage)) return "light";
  if (["awake", "wake", "waking", "awake_in_bed"].includes(stage)) return "awake";
  return null;
}

function featureValue(day: DailyTimelineDay | undefined, feature: RelationshipFeature): number | null {
  if (!day) return null;
  if (feature === "steps") return day.steps.miFitness;
  if (feature === "energy_kcal") return day.nutrition?.energy_kcal ?? null;
  if (feature === "protein_g") return day.nutrition?.protein_g ?? null;
  if (feature === "carbs_g") return day.nutrition?.carbs_g ?? null;
  if (feature === "fat_g") return day.nutrition?.fat_g ?? null;
  if (feature === "bodyweight_kg") return day.weightKg;
  const key = feature === "sleep_minutes" ? "asleep_minutes"
    : feature === "sleep_deep_minutes" ? "deep"
      : feature === "sleep_rem_minutes" ? "rem" : "light";
  if (key === "asleep_minutes") return sumComplete(day.sleep.map((session) => session.asleep_minutes));
  const stageValues = day.sleep.map((session) => {
    const explicit = Object.entries(session.stage_minutes)
      .find(([stage, minutes]) =>
        canonicalSleepStage(stage) === key && minutes !== null && minutes !== undefined,
      )?.[1];
    if (explicit !== undefined && explicit !== null) return explicit;
    if (session.stages.length === 0) return null;
    const recognized = session.stages.filter((stage) => canonicalSleepStage(stage.type) !== null);
    if (!recognized.length || recognized.length !== session.stages.length) return null;
    return recognized.filter((stage) => canonicalSleepStage(stage.type) === key).reduce(
      (sum, stage) => sum + (Date.parse(stage.end) - Date.parse(stage.start)) / 60_000,
      0,
    );
  });
  if (!stageValues.length || stageValues.some((value) => value === null)) return null;
  return stageValues.reduce<number>((sum, value) => sum + value!, 0);
}

/** Correlates prior-day features with one Epley outcome per workout/exercise. */
export function exploreRelationship(
  timeline: DailyTimelineDay[],
  options: {
    exerciseName: string;
    exercise?: ExerciseAnalytics;
    feature: RelationshipFeature;
    lagDays: number;
    windowDays?: number | null;
    startDate?: string;
    endDate?: string;
  },
): CorrelationResult {
  const daily = new Map(timeline.map((day) => [day.date, day]));
  const exercise = options.exercise?.name === options.exerciseName
    ? options.exercise
    : buildExerciseAnalytics(timeline).find((item) => item.name === options.exerciseName);
  const outcomes = exercise?.observations.filter((item) => item.e1rmKg !== null) ?? [];
  const requestedLag = Number.isFinite(options.lagDays) ? Math.trunc(options.lagDays) : 1;
  const lagDays = Math.min(7, Math.max(1, requestedLag));
  const requestedWindow = options.windowDays;
  const windowDays = requestedWindow !== null && requestedWindow !== undefined && Number.isFinite(requestedWindow) && requestedWindow > 0
    ? Math.min(Math.max(1, Math.trunc(requestedWindow)), Math.max(1, timeline.length))
    : null;
  const endDate = options.endDate ?? timeline.at(-1)?.date;
  const windowStart = windowDays && endDate
    ? new Date(Date.parse(`${endDate}T00:00:00Z`) - (windowDays - 1) * 86_400_000).toISOString().slice(0, 10)
    : null;
  const pairs: CorrelationResult["pairs"] = [];
  let missing = 0;
  for (const outcome of outcomes) {
    if (endDate && outcome.date > endDate) continue;
    if (options.startDate && outcome.date < options.startDate) continue;
    if (windowStart && outcome.date < windowStart) continue;
    // Every feature is lagged at least one full local day; aggregate nutrition
    // and steps have no intraday availability timestamp and cannot leak forward.
    const featureDate = new Date(Date.parse(`${outcome.date}T00:00:00Z`) - lagDays * 86_400_000).toISOString().slice(0, 10);
    const x = featureValue(daily.get(featureDate), options.feature);
    if (x === null || !Number.isFinite(x)) {
      missing += 1;
      continue;
    }
    pairs.push({ workoutId: `${outcome.workoutId}:${options.exerciseName}`, date: outcome.date, x, y: outcome.e1rmKg!, dayOffset: lagDays });
  }
  const xs = pairs.map((pair) => pair.x);
  const ys = pairs.map((pair) => pair.y);
  const r = pearson(xs, ys);
  const spearman = pearson(averageRanks(xs), averageRanks(ys));
  const times = pairs.map((pair) => Date.parse(`${pair.date}T00:00:00Z`) / 86_400_000);
  const timeAdjustedPearson = pairs.length > 3
    ? pearson(residualize(xs, times), residualize(ys, times))
    : null;
  const abs = Math.abs(r ?? 0);
  const effectSize = r === null ? "unavailable"
    : abs < 0.1 ? "negligible"
      : abs < 0.3 ? "small"
        : abs < 0.5 ? "moderate" : "large";
  const warnings = [];
  if (pairs.length < 30) warnings.push("Small sample: interpret this estimate as exploratory.");
  if (pairs.length < 4) warnings.push("Confidence interval unavailable for fewer than 4 paired observations.");
  if (r === null && pairs.length >= 2) warnings.push("Pearson correlation is unavailable because the feature or outcome has no variation.");
  if (r !== null && Math.abs(r) >= 1 - 1e-12) warnings.push("Fisher confidence interval is undefined for a perfect sample correlation.");
  if (pairs.length >= 4) warnings.push("The Fisher interval assumes independent pairs; repeated time-series observations may be autocorrelated.");
  if (pairs.length >= 4 && timeAdjustedPearson === null) warnings.push("Time-adjusted Pearson is unavailable because there is no residual variation after the linear time adjustment.");
  warnings.push("Association is not causation; unmeasured confounding may explain the pattern.");
  warnings.push("Multiple features, lags and windows are explored; apparent extremes may occur by chance.");
  warnings.push("Feature values use days before the workout to avoid same-day temporal leakage.");
  return {
    feature: options.feature,
    lagDays,
    windowDays,
    n: pairs.length,
    missing,
    pearson: r,
    spearman,
    timeAdjustedPearson,
    confidence95: fisherInterval(r, pairs.length),
    effectSize,
    warnings,
    pairs,
  };
}

export function rollingCorrelations(
  timeline: DailyTimelineDay[],
  options: { exerciseName: string; feature: RelationshipFeature; lagDays: number; windowDays: number },
): { endDate: string; result: CorrelationResult }[] {
  return timeline.map((day) => ({
    endDate: day.date,
    result: exploreRelationship(timeline, { ...options, endDate: day.date, windowDays: options.windowDays }),
  }));
}

export interface DayTypeComparison {
  metric: string;
  trainingN: number;
  restN: number;
  trainingMedian: number | null;
  restMedian: number | null;
  difference: number | null;
}

function median(values: number[]): number | null {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function compareTrainingAndRestDays(timeline: DailyTimelineDay[]): DayTypeComparison[] {
  const metrics: [string, (day: DailyTimelineDay) => number | null][] = [
    ["Steps (Mi Fitness)", (day) => day.steps.miFitness],
    ["Sleep (minutes)", (day) => sumComplete(day.sleep.map((session) => session.asleep_minutes))],
    ["Energy (kcal)", (day) => day.nutrition?.energy_kcal ?? null],
    ["Protein (g)", (day) => day.nutrition?.protein_g ?? null],
    ["Bodyweight (kg)", (day) => day.weightKg],
  ];
  return metrics.map(([metric, getValue]) => {
    const training = timeline.filter((day) => day.workoutDay).map(getValue).filter((v): v is number => v !== null);
    const rest = timeline.filter((day) => !day.workoutDay).map(getValue).filter((v): v is number => v !== null);
    const trainingMedian = median(training);
    const restMedian = median(rest);
    return {
      metric,
      trainingN: training.length,
      restN: rest.length,
      trainingMedian,
      restMedian,
      difference: trainingMedian === null || restMedian === null ? null : trainingMedian - restMedian,
    };
  });
}

export function insightStatements(
  diagnostics: ImportDiagnostics,
  exerciseAnalytics: ExerciseAnalytics[],
): string[] {
  const statements = [
    `${diagnostics.workoutCount} workouts and ${diagnostics.setCount} source sets were imported; warm-ups are kept separate from working-set analytics.`,
    diagnostics.miFitnessSteps === null
      ? "Mi Fitness step totals are unavailable in this period."
      : `Mi Fitness recorded ${Math.round(diagnostics.miFitnessSteps).toLocaleString("en")} steps across the imported days.`,
    `${diagnostics.validSleepDays} days contain a valid sleep duration; sleep is assigned to the local wake date.`,
  ];
  const strongest = exerciseAnalytics
    .filter((exercise) => exercise.observations.filter((row) => row.e1rmKg !== null).length >= 3)
    .sort((a, b) => b.workoutCount - a.workoutCount)[0];
  if (strongest) {
    const e1rmSample = strongest.observations.filter((row) => row.e1rmKg !== null).length;
    statements.push(`${strongest.name}: ${e1rmSample} sessions had eligible loaded reps for Epley estimates; ${strongest.workoutCount} sessions and ${strongest.workingSetCount} non-warmup working sets were recorded. Epley values are estimates, not tested maxima.`);
  }
  if (
    diagnostics.duplicateDates.length ||
    diagnostics.duplicateDateFieldConflicts.length ||
    diagnostics.duplicateWorkoutKeys.length ||
    diagnostics.duplicateWorkoutSetKeys.length ||
    diagnostics.duplicateWorkoutSetConflicts.length ||
    diagnostics.duplicateSleepIntervals.length ||
    diagnostics.duplicateFoodCandidates
  ) {
    statements.push("Duplicate source records were detected and handled as described in import diagnostics.");
  }
  return statements;
}

