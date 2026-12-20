import { checkInInputSchema } from "../../context/check-ins";
import type { CheckInFields, ExerciseMetric, ExerciseSnapshot, LoadConvention, SetType } from "../../types";
import { normalizeCsvHeader, parseCsvRecords } from "../csv";
import {
  MAX_IMPORT_BYTES,
  MAX_IMPORT_CSV_ROWS,
  MAX_IMPORT_ISSUES,
  MAX_IMPORT_SETS,
  MAX_IMPORT_WORKOUTS,
  type ImportAdapter,
  type ImportIssue,
  type ImportParseResult,
  type ParsedCheckIn,
  type ParsedImportDocument,
  type ParsedWorkout,
  type ParsedWorkoutExercise,
  type ParsedWorkoutSet,
} from "../types";
import { isValidTimeZone, parseImportTimestamp } from "../time";

const METRICS: ExerciseMetric[] = [
  "load",
  "reps",
  "weighted_bodyweight",
  "assisted_bodyweight",
  "duration",
  "distance_duration",
  "distance_load",
];
const CONVENTIONS: LoadConvention[] = ["total", "per_side", "per_dumbbell"];
const SET_TYPES: SetType[] = ["warmup", "normal", "drop", "failure"];

const CONTEXT_COLUMNS = [
  "sleep_hours",
  "sleep_quality",
  "energy",
  "meal_timing_minutes",
  "meal_status",
  "caffeine_used",
  "caffeine_mg",
  "stress",
  "hydration_feeling",
  "soreness",
  "checkin_notes",
  "checkin_tags",
] as const;

const KNOWN_COLUMNS = new Set<string>([
  "date",
  "time",
  "timezone",
  "duration_minutes",
  "workout_id",
  "workout_title",
  "exercise",
  "exercise_id",
  "metric",
  "convention",
  "equipment",
  "set_type",
  "set_index",
  "load_kg",
  "reps",
  "rpe",
  "duration_seconds",
  "distance_m",
  "completed",
  "completed_at",
  "rest_seconds",
  "notes",
  "exercise_notes",
  ...CONTEXT_COLUMNS,
]);

interface ParsedNumber {
  value: number | null;
  error: string | null;
}

function parseNumberCell(
  raw: string,
  label: string,
  options: { min: number; max: number; integer?: boolean },
): ParsedNumber {
  const trimmed = raw.trim();
  if (!trimmed) return { value: null, error: null };
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return { value: null, error: `${label} must be a number.` };
  if (options.integer && !Number.isInteger(value)) {
    return { value: null, error: `${label} must be a whole number.` };
  }
  if (value < options.min || value > options.max) {
    return { value: null, error: `${label} must be between ${options.min} and ${options.max}.` };
  }
  return { value, error: null };
}

function parseBoolCell(raw: string, label: string): { value: boolean | null; error: string | null } {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return { value: null, error: null };
  if (["true", "1", "yes", "y"].includes(trimmed)) return { value: true, error: null };
  if (["false", "0", "no", "n"].includes(trimmed)) return { value: false, error: null };
  return { value: null, error: `${label} must be true or false.` };
}

function cell(row: string[], index: number): string {
  return index >= 0 ? (row[index] ?? "") : "";
}

function parseCoordinate(raw: string): string | null {
  return raw.trim() || null;
}

interface ParsedRow {
  line: number;
  groupKey: string;
  title: string;
  startAt: string;
  endAt: string | null;
  timezone: string;
  exerciseKey: string;
  sourceExerciseId: string | null;
  snapshot: ExerciseSnapshot;
  restSeconds: number | null;
  exerciseNotes: string | null;
  set: {
    setType: SetType;
    setIndex: number | null;
    targetRepsMin: null;
    targetRepsMax: null;
    targetLoadKg: null;
    targetRpe: null;
    targetDurationSeconds: null;
    targetDistanceM: null;
    actualLoadKg: number | null;
    actualReps: number | null;
    actualRpe: number | null;
    durationSeconds: number | null;
    distanceM: number | null;
    completedAt: string | null;
    note: string | null;
  };
  /** Explicit metric from the `metric` column, or null when inferred per exercise group. */
  explicitMetric: ExerciseMetric | null;
  /** Value-bearing fields for group-level metric inference. */
  hasLoad: boolean;
  hasDuration: boolean;
  hasDistance: boolean;
  context: Record<(typeof CONTEXT_COLUMNS)[number], string>;
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function buildCheckInFields(raw: Record<(typeof CONTEXT_COLUMNS)[number], string>): {
  present: boolean;
  fields: CheckInFields | null;
  error: string | null;
} {
  const anyPresent = CONTEXT_COLUMNS.some((column) => raw[column].trim() !== "");
  if (!anyPresent) return { present: false, fields: null, error: null };

  const boolValue = (value: string): string | null => {
    const normalized = value.trim().toLowerCase();
    if (!normalized) return null;
    if (["true", "1", "yes", "y"].includes(normalized)) return "true";
    if (["false", "0", "no", "n"].includes(normalized)) return "false";
    return value;
  };
  const valueOrNull = (value: string): string | null => value.trim() || null;
  const parsed = checkInInputSchema.safeParse({
    sleepHours: valueOrNull(raw.sleep_hours),
    sleepQuality: valueOrNull(raw.sleep_quality),
    energy: valueOrNull(raw.energy),
    mealTimingMinutes: valueOrNull(raw.meal_timing_minutes),
    mealStatus: valueOrNull(raw.meal_status),
    caffeineUsed: boolValue(raw.caffeine_used),
    caffeineMg: valueOrNull(raw.caffeine_mg),
    stress: valueOrNull(raw.stress),
    hydrationFeeling: valueOrNull(raw.hydration_feeling),
    soreness: valueOrNull(raw.soreness),
    notes: valueOrNull(raw.checkin_notes),
    tags: raw.checkin_tags.trim(),
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      present: true,
      fields: null,
      error: `Check-in ${issue?.path.map(String).join(".") || "value"}: ${issue?.message ?? "invalid value."}`,
    };
  }
  return { present: true, fields: parsed.data as CheckInFields, error: null };
}

function parseGenericCsv(content: string, defaultTimezone: string): ImportParseResult {
  // Char count <= byte count for UTF-8, so this conservatively rejects any
  // file whose byte length exceeds the cap; the API route enforces bytes exactly.
  if (content.length > MAX_IMPORT_BYTES) {
    return {
      ok: false,
      issues: [
        { path: "file", message: `A CSV file can contain at most ${MAX_IMPORT_BYTES} bytes.` },
      ],
    };
  }
  const parsedCsv = parseCsvRecords(content);
  if (!parsedCsv.ok) {
    return { ok: false, issues: [{ path: "file", message: parsedCsv.error }] };
  }
  const records = parsedCsv.records;
  if (records.length === 0) {
    return { ok: false, issues: [{ path: "header", message: "The CSV file is empty." }] };
  }

  const headerRecord = records[0];
  const headers = headerRecord.fields.map(normalizeCsvHeader);
  if (headers.every((header) => header === "")) {
    return { ok: false, issues: [{ path: "header", message: "The CSV header row is empty." }] };
  }
  const headerIndex = new Map<string, number>();
  const issues: ImportIssue[] = [];
  const warnings: string[] = [];
  let overflow = 0;
  const addIssue = (path: string, message: string) => {
    if (issues.length >= MAX_IMPORT_ISSUES) {
      overflow += 1;
      return;
    }
    issues.push({ path, message });
  };

  headers.forEach((header, index) => {
    if (!header) {
      addIssue(`header.${index + 1}`, "Header cells cannot be blank.");
      return;
    }
    if (headerIndex.has(header)) {
      addIssue(`header.${index + 1}`, `Duplicate column "${header}".`);
      return;
    }
    headerIndex.set(header, index);
    if (!KNOWN_COLUMNS.has(header)) {
      warnings.push(`Ignored unsupported CSV column "${header}".`);
    }
  });

  for (const required of ["date", "exercise"]) {
    if (!headerIndex.has(required)) {
      addIssue("header", `Missing required column "${required}".`);
    }
  }
  if (issues.length > 0) return { ok: false, issues: issueList(issues, overflow) };

  const dataRecords = records.slice(1);
  if (dataRecords.length === 0) {
    return { ok: false, issues: [{ path: "file", message: "The CSV file has a header but no data rows." }] };
  }
  if (dataRecords.length > MAX_IMPORT_CSV_ROWS) {
    return {
      ok: false,
      issues: [{ path: "file", message: `A CSV file can contain at most ${MAX_IMPORT_CSV_ROWS} rows.` }],
    };
  }

  const col = (name: string): number => headerIndex.get(name) ?? -1;
  const parsedRows: ParsedRow[] = [];

  for (const record of dataRecords) {
    const row = record.fields;
    if (row.length > headers.length && row.slice(headers.length).some((value) => value.trim() !== "")) {
      addIssue(`Row ${record.line}`, "Row has more cells than the header row.");
      continue;
    }
    const rowIssues: ImportIssue[] = [];
    const rowAdd = (message: string) => rowIssues.push({ path: `Row ${record.line}`, message });

    const timezoneRaw = cell(row, col("timezone")).trim();
    const timezone = timezoneRaw || defaultTimezone;
    if (!isValidTimeZone(timezone)) {
      rowAdd(`Unknown timezone "${timezone}".`);
    }

    const dateRaw = cell(row, col("date"));
    const timeRaw = cell(row, col("time"));
    const timestamp = isValidTimeZone(timezone)
      ? parseImportTimestamp(dateRaw, timeRaw, timezone)
      : { iso: null, error: "Unknown timezone." };
    if (timestamp.error !== null) rowAdd(timestamp.error);

    const titleRaw = cell(row, col("workout_title")).trim();
    const title = titleRaw || "Imported workout";
    if (title.length > 80) rowAdd("workout_title must be 80 characters or fewer.");
    const workoutId = cell(row, col("workout_id")).trim();
    if (workoutId.length > 100) rowAdd("workout_id must be 100 characters or fewer.");

    const durationResult = parseNumberCell(cell(row, col("duration_minutes")), "duration_minutes", {
      min: 0,
      max: 1440,
    });
    if (durationResult.error) rowAdd(durationResult.error);
    let endAt: string | null = null;
    if (timestamp.iso && durationResult.value !== null) {
      endAt = new Date(Date.parse(timestamp.iso) + durationResult.value * 60_000).toISOString();
    }

    const exerciseName = cell(row, col("exercise")).trim();
    if (!exerciseName) rowAdd("exercise is required.");
    if (exerciseName.length > 120) rowAdd("exercise must be 120 characters or fewer.");
    const sourceExerciseId = cell(row, col("exercise_id")).trim() || null;
    if (sourceExerciseId && sourceExerciseId.length > 100) {
      rowAdd("exercise_id must be 100 characters or fewer.");
    }
    const equipmentRaw = cell(row, col("equipment")).trim();
    if (equipmentRaw.length > 80) rowAdd("equipment must be 80 characters or fewer.");

    const setTypeRaw = cell(row, col("set_type")).trim().toLowerCase();
    const setType = (setTypeRaw || "normal") as SetType;
    if (!SET_TYPES.includes(setType)) {
      rowAdd(`set_type must be one of ${SET_TYPES.join(", ")}.`);
    }

    const setIndexResult = parseNumberCell(cell(row, col("set_index")), "set_index", {
      min: 0,
      max: 100,
      integer: true,
    });
    if (setIndexResult.error) rowAdd(setIndexResult.error);

    const loadResult = parseNumberCell(cell(row, col("load_kg")), "load_kg", { min: 0, max: 2000 });
    if (loadResult.error) rowAdd(loadResult.error);
    const repsResult = parseNumberCell(cell(row, col("reps")), "reps", {
      min: 0,
      max: 999,
      integer: true,
    });
    if (repsResult.error) rowAdd(repsResult.error);
    const rpeResult = parseNumberCell(cell(row, col("rpe")), "rpe", { min: 1, max: 10 });
    if (rpeResult.error) rowAdd(rpeResult.error);
    const durationSecondsResult = parseNumberCell(
      cell(row, col("duration_seconds")),
      "duration_seconds",
      { min: 0, max: 86_400, integer: true },
    );
    if (durationSecondsResult.error) rowAdd(durationSecondsResult.error);
    const distanceResult = parseNumberCell(cell(row, col("distance_m")), "distance_m", {
      min: 0,
      max: 1_000_000,
    });
    if (distanceResult.error) rowAdd(distanceResult.error);

    const metricRaw = cell(row, col("metric")).trim().toLowerCase();
    const hasLoad = loadResult.value !== null;
    const hasDuration = durationSecondsResult.value !== null;
    const hasDistance = distanceResult.value !== null;
    // Metric is inferred per exercise group, not per row: an incomplete set
    // with no values must not force a different metric than its siblings.
    // Convention, however, can be checked now: it is required exactly when
    // the row carries a load, and must be valid when present.
    const explicitMetric = metricRaw ? (metricRaw as ExerciseMetric) : null;
    if (metricRaw && !METRICS.includes(metricRaw as ExerciseMetric)) {
      rowAdd(`metric must be one of ${METRICS.join(", ")}.`);
    }

    const conventionRaw = cell(row, col("convention")).trim().toLowerCase();
    const convention = (conventionRaw || (hasLoad ? "total" : "")) as LoadConvention | "";
    if (convention && !CONVENTIONS.includes(convention as LoadConvention)) {
      rowAdd(`convention must be one of ${CONVENTIONS.join(", ")}.`);
    }
    if (!convention && hasLoad) rowAdd("convention is required for load exercises.");

    const restResult = parseNumberCell(cell(row, col("rest_seconds")), "rest_seconds", {
      min: 0,
      max: 3600,
      integer: true,
    });
    if (restResult.error) rowAdd(restResult.error);
    const exerciseNotesRaw = parseCoordinate(cell(row, col("exercise_notes")));
    if (exerciseNotesRaw && exerciseNotesRaw.length > 500) {
      rowAdd("exercise_notes must be 500 characters or fewer.");
    }
    const noteRaw = parseCoordinate(cell(row, col("notes")));
    if (noteRaw && noteRaw.length > 300) rowAdd("notes must be 300 characters or fewer.");

    const completedResult = parseBoolCell(cell(row, col("completed")), "completed");
    if (completedResult.error) rowAdd(completedResult.error);
    const completed = completedResult.value !== false;

    const completedAtRaw = cell(row, col("completed_at")).trim();
    let completedAt: string | null = null;
    if (completed) {
      if (completedAtRaw) {
        const completedParsed = parseImportTimestamp(completedAtRaw, "", timezone);
        if (completedParsed.error !== null) {
          rowAdd(`completed_at must be an ISO timestamp (${completedParsed.error})`);
        } else {
          completedAt = completedParsed.iso;
        }
      } else if (timestamp.iso) {
        completedAt = timestamp.iso;
      }
    }

    if (
      completed &&
      loadResult.value === null &&
      repsResult.value === null &&
      durationSecondsResult.value === null &&
      distanceResult.value === null
    ) {
      rowAdd(
        "Provide at least one of load_kg, reps, duration_seconds or distance_m for a completed set, or set completed=false.",
      );
    }

    const context = Object.fromEntries(
      CONTEXT_COLUMNS.map((column) => [column, cell(row, col(column))]),
    ) as Record<(typeof CONTEXT_COLUMNS)[number], string>;

    if (rowIssues.length > 0) {
      for (const issue of rowIssues) addIssue(issue.path, issue.message);
      continue;
    }
    if (!timestamp.iso) continue;

    const rowKey = workoutId
      ? `id:${workoutId}`
      : `${normalizeName(title)}|${timestamp.iso}`;
    parsedRows.push({
      line: record.line,
      groupKey: rowKey,
      title,
      startAt: timestamp.iso,
      endAt,
      timezone,
      exerciseKey: normalizeName(exerciseName),
      sourceExerciseId,
      snapshot: {
        name: exerciseName,
        equipment: equipmentRaw,
        // Placeholder; resolved from the exercise group before grouping completes.
        metric: "reps",
        convention: convention === "" ? null : (convention as LoadConvention),
      },
      explicitMetric,
      hasLoad,
      hasDuration,
      hasDistance,
      restSeconds: restResult.value,
      exerciseNotes: exerciseNotesRaw,
      set: {
        setType,
        setIndex: setIndexResult.value,
        targetRepsMin: null,
        targetRepsMax: null,
        targetLoadKg: null,
        targetRpe: null,
        targetDurationSeconds: null,
        targetDistanceM: null,
        actualLoadKg: loadResult.value,
        actualReps: repsResult.value,
        actualRpe: rpeResult.value,
        durationSeconds: durationSecondsResult.value,
        distanceM: distanceResult.value,
        completedAt,
        note: noteRaw,
      },
      context,
    });
  }

  if (issues.length > 0) return { ok: false, issues: issueList(issues, overflow) };

  // Group rows into workouts and exercises, validating consistency within a group.
  const groups = new Map<string, ParsedRow[]>();
  for (const row of parsedRows) {
    const list = groups.get(row.groupKey) ?? [];
    list.push(row);
    groups.set(row.groupKey, list);
  }

  const workouts: ParsedWorkout[] = [];
  const checkIns: ParsedCheckIn[] = [];
  let totalSets = 0;
  let workoutIndex = 0;

  for (const groupRows of groups.values()) {
    const first = groupRows[0];
    const workoutLine = first.line;
    const groupIssues: ImportIssue[] = [];

    for (const row of groupRows.slice(1)) {
      if (row.startAt !== first.startAt) {
        groupIssues.push({ path: `Row ${row.line}`, message: "Rows sharing workout_id must share the same session date and time." });
      }
      if (row.timezone !== first.timezone) {
        groupIssues.push({ path: `Row ${row.line}`, message: "Rows sharing workout_id must share the same timezone." });
      }
      if (row.title !== first.title) {
        groupIssues.push({ path: `Row ${row.line}`, message: "Rows sharing workout_id must share the same workout_title." });
      }
      if (row.endAt !== null && first.endAt !== null && row.endAt !== first.endAt) {
        groupIssues.push({ path: `Row ${row.line}`, message: "Rows sharing workout_id must share the same duration_minutes." });
      }
    }

    const endAt = groupRows.find((row) => row.endAt !== null)?.endAt ?? null;

    const exerciseMap = new Map<string, ParsedRow[]>();
    for (const row of groupRows) {
      const list = exerciseMap.get(row.exerciseKey) ?? [];
      list.push(row);
      exerciseMap.set(row.exerciseKey, list);
    }

    const exercises: ParsedWorkoutExercise[] = [];
    let exerciseIndex = 0;
    for (const exerciseRows of exerciseMap.values()) {
      const exFirst = exerciseRows[0];
      // Resolve the exercise's metric once: an explicit `metric` wins; otherwise
      // infer from any row in the group (loads > durations > distances > reps).
      const explicitMetrics = [...new Set(exerciseRows.map((row) => row.explicitMetric).filter(Boolean))];
      if (explicitMetrics.length > 1) {
        groupIssues.push({
          path: `Row ${exFirst.line}`,
          message: `Exercise "${exFirst.snapshot.name}" has conflicting metric values within this workout.`,
        });
        continue;
      }
      const resolvedMetric: ExerciseMetric =
        explicitMetrics[0] ??
        (exerciseRows.some((row) => row.hasLoad)
          ? "load"
          : exerciseRows.some((row) => row.hasDuration)
            ? "duration"
            : exerciseRows.some((row) => row.hasDistance)
              ? "distance_duration"
              : "reps");
      // Convention defaults to "total" for load exercises only when no row sets one;
      // explicit conventions are checked against the first row below.
      const resolvedConvention = exerciseRows.find((row) => row.snapshot.convention)?.snapshot.convention ?? null;
      const resolvedSnapshot: ExerciseSnapshot = {
        name: exFirst.snapshot.name,
        equipment: exFirst.snapshot.equipment,
        metric: resolvedMetric,
        convention: resolvedMetric === "load" ? (resolvedConvention ?? "total") : resolvedConvention,
      };
      const usedIndices = new Set<number>();
      let nextAuto = 0;
      const sets: ParsedWorkoutSet[] = [];

      for (const row of exerciseRows) {
        if (
          row.explicitMetric !== null &&
          row.explicitMetric !== resolvedMetric
        ) {
          // Unreachable given the conflict check above; kept for safety.
          continue;
        }
        if (
          row.snapshot.convention !== null &&
          resolvedConvention !== null &&
          row.snapshot.convention !== resolvedConvention
        ) {
          groupIssues.push({
            path: `Row ${row.line}`,
            message: `Exercise "${exFirst.snapshot.name}" has inconsistent convention within this workout.`,
          });
          continue;
        }
        if (row.snapshot.equipment !== exFirst.snapshot.equipment) {
          groupIssues.push({
            path: `Row ${row.line}`,
            message: `Exercise "${exFirst.snapshot.name}" has inconsistent equipment within this workout.`,
          });
          continue;
        }
        if (row.restSeconds !== null && exFirst.restSeconds !== null && row.restSeconds !== exFirst.restSeconds) {
          groupIssues.push({
            path: `Row ${row.line}`,
            message: `Exercise "${exFirst.snapshot.name}" has conflicting rest_seconds values within this workout.`,
          });
        }
        if (row.exerciseNotes && exFirst.exerciseNotes && row.exerciseNotes !== exFirst.exerciseNotes) {
          groupIssues.push({
            path: `Row ${row.line}`,
            message: `Exercise "${exFirst.snapshot.name}" has conflicting exercise_notes values within this workout.`,
          });
        }
        if (row.sourceExerciseId && exFirst.sourceExerciseId && row.sourceExerciseId !== exFirst.sourceExerciseId) {
          groupIssues.push({
            path: `Row ${row.line}`,
            message: `Exercise "${exFirst.snapshot.name}" has conflicting exercise_id values within this workout.`,
          });
        }

        let setIndex = row.set.setIndex;
        if (setIndex === null) {
          while (usedIndices.has(nextAuto)) nextAuto += 1;
          setIndex = nextAuto;
          nextAuto += 1;
        } else if (usedIndices.has(setIndex)) {
          groupIssues.push({
            path: `Row ${row.line}`,
            message: `Exercise "${exFirst.snapshot.name}" has duplicate set_index ${setIndex}.`,
          });
          continue;
        }
        usedIndices.add(setIndex);
        sets.push({
          sourceId: "",
          ...row.set,
          setIndex,
        });
      }

      sets.sort((a, b) => a.setIndex - b.setIndex);
      const denseSets = sets.map((set, index) => ({
        ...set,
        sourceId: `csv-w${workoutIndex}-e${exerciseIndex}-s${index}`,
        setIndex: index,
      }));
      totalSets += denseSets.length;
      exercises.push({
        sourceId: `csv-w${workoutIndex}-e${exerciseIndex}`,
        sourceExerciseId: exerciseRows.find((row) => row.sourceExerciseId)?.sourceExerciseId ?? null,
        snapshot: resolvedSnapshot,
        restSeconds: exerciseRows.find((row) => row.restSeconds !== null)?.restSeconds ?? null,
        notes: exerciseRows.find((row) => row.exerciseNotes)?.exerciseNotes ?? null,
        sets: denseSets,
      });
      exerciseIndex += 1;
    }

    // Merge check-in context across the workout's rows, rejecting conflicts.
    const mergedContext = {} as Record<(typeof CONTEXT_COLUMNS)[number], string>;
    for (const column of CONTEXT_COLUMNS) {
      const values = groupRows.map((row) => row.context[column]).filter((value) => value.trim() !== "");
      if (values.length === 0) {
        mergedContext[column] = "";
        continue;
      }
      const distinct = new Set(values.map((value) => value.trim()));
      if (distinct.size > 1) {
        groupIssues.push({
          path: `Row ${workoutLine}`,
          message: `Conflicting ${column} values within one workout. Repeat the same check-in values on every row.`,
        });
      }
      mergedContext[column] = values[0];
    }

    if (groupIssues.length > 0) {
      for (const issue of groupIssues) addIssue(issue.path, issue.message);
      continue;
    }
    if (issues.length > 0) continue;

    const workoutSourceId = `csv-workout-${workoutIndex + 1}`;
    workouts.push({
      sourceId: workoutSourceId,
      title: first.title,
      status: "completed",
      sourceRoutineId: null,
      planSnapshot: null,
      startAt: first.startAt,
      endAt,
      timezone: first.timezone,
      createdAt: first.startAt,
      updatedAt: first.startAt,
      exercises,
    });

    const checkIn = buildCheckInFields(mergedContext);
    if (checkIn.error) {
      addIssue(`Row ${workoutLine}`, checkIn.error);
      continue;
    }
    if (checkIn.present && checkIn.fields) {
      checkIns.push({
        sourceId: `csv-checkin-${workoutIndex + 1}`,
        sourceWorkoutId: workoutSourceId,
        capturedAt: first.startAt,
        retrospective: false,
        createdAt: first.startAt,
        updatedAt: first.startAt,
        fields: checkIn.fields,
      });
    }
    workoutIndex += 1;
  }

  if (issues.length > 0) return { ok: false, issues: issueList(issues, overflow) };
  if (workouts.length > MAX_IMPORT_WORKOUTS) {
    return {
      ok: false,
      issues: [{ path: "file", message: `A file can contain at most ${MAX_IMPORT_WORKOUTS} workouts.` }],
    };
  }
  if (totalSets > MAX_IMPORT_SETS) {
    return {
      ok: false,
      issues: [{ path: "file", message: `A file can contain at most ${MAX_IMPORT_SETS} sets.` }],
    };
  }

  const document: ParsedImportDocument = {
    routines: [],
    workouts,
    checkIns,
    unsupported: [],
    warnings,
  };
  return { ok: true, document };
}

function issueList(issues: ImportIssue[], overflow: number): ImportIssue[] {
  if (overflow <= 0) return issues;
  return [
    ...issues,
    {
      path: "",
      message: `...and ${overflow} more issue${overflow === 1 ? "" : "s"} not shown.`,
    },
  ];
}

export const genericCsvAdapter: ImportAdapter = {
  id: "generic-csv",
  label: "Generic tracker CSV",
  description:
    "One row per set with date, exercise and optional load/reps/duration/context columns. See docs/import-format.md.",
  format: "csv",

  detect({ filename, content }) {
    if (/\.csv$/i.test(filename)) return true;
    if (content.trimStart().startsWith("{")) return false;
    const firstLine = content.split(/\r?\n/, 1)[0] ?? "";
    return /(^|,)\s*date\s*,/i.test(firstLine) && /(^|,)\s*exercise\s*(,|$)/i.test(firstLine);
  },

  parse(content, context): ImportParseResult {
    return parseGenericCsv(content, context.timezone || "UTC");
  },
};
