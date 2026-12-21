import { describe, expect, it } from "vitest";
import {
  buildMonthGrid,
  localDateKey,
  localMonthKey,
  localTimeMinutes,
  shiftMonthKey,
  startOfWeekMonday,
} from "@/lib/analytics/dates";
import {
  bestWorkingSet,
  buildExerciseProgress,
  computePersonalRecords,
  e1rmUnsupportedReason,
  estimateE1rm,
  exerciseComparableKey,
  listExerciseRefs,
  summarizeSession,
  volumeLoadForSets,
  volumeUnsupportedReason,
  weeklyFrequency,
} from "@/lib/analytics/engine";
import { compareWorkoutWithPrevious } from "@/lib/analytics/comparison";
import {
  buildContextExplorer,
  contextFactors,
  getFactor,
  normalizeExplorerFilters,
  outcomesForMetric,
} from "@/lib/analytics/context";
import { previousExerciseReferences } from "@/lib/analytics/reference";
import {
  normalizeProgressRange,
  PROGRESS_RANGE_OPTIONS,
  progressRangeLabel,
  progressRangeStart,
} from "@/lib/analytics/ranges";
import { loadSampleWorkouts } from "@/lib/analytics/sample";
import { buildMuscleExposure } from "@/lib/analytics/muscle-exposure";
import { filterHistoryWorkouts, normalizeHistoryQuery, sessionsByLocalDate } from "@/lib/workouts/history";
import type { AnalyticsExercise, AnalyticsSet, AnalyticsWorkout } from "@/lib/analytics/types";
import type { CheckInFields, ExerciseMetric, ExerciseSnapshot, LoadConvention, SetType } from "@/lib/types";

const BENCH: ExerciseSnapshot = {
  name: "Barbell bench press",
  equipment: "Barbell",
  metric: "load",
  convention: "total",
};

function snapshot(
  metric: ExerciseMetric,
  convention: LoadConvention | null = null,
  name = "Test exercise",
): ExerciseSnapshot {
  return { name, equipment: "Test", metric, convention };
}

function makeSet(overrides: Partial<AnalyticsSet> & { setType?: SetType } = {}): AnalyticsSet {
  return {
    id: overrides.id ?? `set-${Math.random().toString(36).slice(2)}`,
    setIndex: overrides.setIndex ?? 0,
    setType: overrides.setType ?? "normal",
    actualLoadKg: overrides.actualLoadKg ?? null,
    actualReps: overrides.actualReps ?? null,
    actualRpe: overrides.actualRpe ?? null,
    durationSeconds: overrides.durationSeconds ?? null,
    distanceM: overrides.distanceM ?? null,
    completedAt: overrides.completedAt === undefined ? "2026-12-01T18:00:00.000Z" : overrides.completedAt,
    note: overrides.note ?? null,
  };
}

function makeExercise(
  exerciseId: string,
  snap: ExerciseSnapshot,
  sets: AnalyticsSet[],
  overrides: Partial<AnalyticsExercise> = {},
): AnalyticsExercise {
  return {
    id: overrides.id ?? `entry-${Math.random().toString(36).slice(2)}`,
    exerciseId,
    loggedPosition: overrides.loggedPosition ?? 0,
    snapshot: snap,
    primaryMuscles: overrides.primaryMuscles,
    secondaryMuscles: overrides.secondaryMuscles,
    sets,
    restSeconds: null,
    notes: null,
  };
}

function makeContext(overrides: Partial<CheckInFields> = {}): CheckInFields {
  return {
    sleepHours: null,
    sleepQuality: null,
    energy: null,
    mealTimingMinutes: null,
    mealStatus: null,
    caffeineUsed: null,
    caffeineMg: null,
    stress: null,
    hydrationFeeling: null,
    soreness: null,
    notes: null,
    tags: [],
    ...overrides,
  };
}

let workoutSequence = 0;

function makeWorkout(overrides: Partial<AnalyticsWorkout> & { exercises?: AnalyticsExercise[] } = {}): AnalyticsWorkout {
  workoutSequence += 1;
  const startAt = overrides.startAt ?? `2026-11-${String((workoutSequence % 27) + 1).padStart(2, "0")}T18:00:00.000Z`;
  const startMs = new Date(startAt).getTime();
  return {
    id: overrides.id ?? `workout-${workoutSequence}`,
    title: overrides.title ?? "Session",
    status: overrides.status ?? "completed",
    sourceRoutineId: overrides.sourceRoutineId ?? null,
    planSnapshot: overrides.planSnapshot ?? null,
    startAt,
    endAt: overrides.endAt === undefined ? new Date(startMs + 60 * 60 * 1000).toISOString() : overrides.endAt,
    timezone: overrides.timezone ?? "UTC",
    context: overrides.context === undefined ? null : overrides.context,
    exercises: overrides.exercises ?? [],
    source: overrides.source ?? "real",
  };
}

function benchWorkout(
  overrides: Partial<AnalyticsWorkout> & {
    load?: number;
    reps?: number;
    rpe?: number | null;
    context?: CheckInFields | null;
  } = {},
): AnalyticsWorkout {
  const load = overrides.load ?? 80;
  const reps = overrides.reps ?? 5;
  return makeWorkout({
    ...overrides,
    exercises: overrides.exercises ?? [
      makeExercise("bench", BENCH, [
        makeSet({
          actualLoadKg: load,
          actualReps: reps,
          actualRpe: overrides.rpe ?? null,
        }),
      ]),
    ],
  });
}

describe("analytics: e1RM, volume and working-set rules", () => {
  it("computes Epley estimates only for completed comparable working sets", () => {
    const set = makeSet({ actualLoadKg: 90, actualReps: 5 });
    expect(estimateE1rm(set, BENCH)).toBeCloseTo(105, 6);
    expect(estimateE1rm(makeSet({ actualLoadKg: 90, actualReps: 1 }), BENCH)).toBe(90);
    expect(estimateE1rm(makeSet({ actualLoadKg: 100, actualReps: 10 }), BENCH)).toBeCloseTo(133.3333, 3);
    expect(estimateE1rm(makeSet({ actualLoadKg: 100, actualReps: 11 }), BENCH)).toBeNull();
    expect(estimateE1rm(makeSet({ actualLoadKg: 0, actualReps: 5 }), BENCH)).toBeNull();
    expect(estimateE1rm(makeSet({ actualLoadKg: 90, actualReps: 5, setType: "warmup" }), BENCH)).toBeNull();
    expect(estimateE1rm(makeSet({ actualLoadKg: 90, actualReps: 5, setType: "drop" }), BENCH)).toBeNull();
    expect(estimateE1rm(makeSet({ actualLoadKg: 90, actualReps: 5, setType: "failure" }), BENCH)).toBeNull();
    expect(estimateE1rm(makeSet({ actualLoadKg: 90, actualReps: 5, completedAt: null }), BENCH)).toBeNull();
    expect(estimateE1rm(set, snapshot("reps", null))).toBeNull();
    expect(estimateE1rm(set, snapshot("load", null))).toBeNull();
    expect(estimateE1rm(set, snapshot("load", "per_dumbbell"))).toBeCloseTo(105, 6);
    expect(e1rmUnsupportedReason(snapshot("reps", null))).toContain("weight + reps");
    expect(e1rmUnsupportedReason(snapshot("load", null))).toContain("convention");
    expect(e1rmUnsupportedReason(BENCH)).toBeNull();
  });

  it("excludes warmups and classifies drop, failure and incomplete sets", () => {
    const sets = [
      makeSet({ actualLoadKg: 40, actualReps: 10, setType: "warmup" }),
      makeSet({ actualLoadKg: 80, actualReps: 5 }),
      makeSet({ actualLoadKg: 80, actualReps: 3 }),
      makeSet({ actualLoadKg: 85, actualReps: 2, setType: "failure" }),
      makeSet({ actualLoadKg: 60, actualReps: 8, setType: "drop" }),
      makeSet({ actualLoadKg: 80, actualReps: 5, completedAt: null }),
    ];
    const workout = makeWorkout({
      startAt: "2026-11-10T18:00:00.000Z",
      endAt: "2026-11-10T19:00:00.000Z",
      exercises: [makeExercise("bench", BENCH, sets)],
    });
    const summary = summarizeSession(workout);
    expect(summary.durationSeconds).toBe(3600);
    expect(summary.totalSets).toBe(6);
    expect(summary.completedSets).toBe(5);
    expect(summary.workingSets).toBe(2);
    expect(summary.warmupSets).toBe(1);
    expect(summary.dropSets).toBe(1);
    expect(summary.failureSets).toBe(1);
    expect(summary.incompleteSets).toBe(1);
    // Only the two completed normal sets contribute to volume.
    expect(summary.volumeKg).toBe(80 * 5 + 80 * 3);
    expect(summary.volumeExcludedSets).toBe(0);

    const best = bestWorkingSet(sets, BENCH);
    expect(best?.actualLoadKg).toBe(80);
    expect(best?.actualReps).toBe(5);
    expect(volumeLoadForSets(sets, BENCH)).toBe(640);
  });

  it("distinguishes an explicit zero load from no eligible working sets", () => {
    expect(volumeLoadForSets([makeSet({ actualLoadKg: 0, actualReps: 5 })], BENCH)).toBe(0);
    expect(volumeLoadForSets([makeSet({ actualLoadKg: 0, actualReps: 5, setType: "warmup" })], BENCH)).toBeNull();
    expect(volumeLoadForSets([makeSet({ actualLoadKg: 80, actualReps: 5, completedAt: null })], BENCH)).toBeNull();

    const zeroWorkout = makeWorkout({
      exercises: [makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 0, actualReps: 5 })])],
    });
    const zeroSummary = summarizeSession(zeroWorkout);
    expect(zeroSummary.volumeKg).toBe(0);
    expect(zeroSummary.workingSets).toBe(1);

    const warmupOnly = makeWorkout({
      exercises: [
        makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 40, actualReps: 10, setType: "warmup" })]),
      ],
    });
    const warmupSummary = summarizeSession(warmupOnly);
    expect(warmupSummary.volumeKg).toBeNull();
    expect(warmupSummary.workingSets).toBe(0);
    expect(bestWorkingSet(warmupOnly.exercises[0].sets, BENCH)).toBeNull();
  });

  it("reports unsupported metrics instead of assuming an e1RM or volume", () => {
    const pullup = snapshot("reps", null, "Pull-up");
    const sets = [makeSet({ actualReps: 8 }), makeSet({ actualReps: 12 }), makeSet({ actualReps: 6, setType: "warmup" })];
    expect(volumeUnsupportedReason(pullup)).toContain("weight + reps");
    expect(volumeLoadForSets(sets, pullup)).toBeNull();
    expect(e1rmUnsupportedReason(pullup)).not.toBeNull();
    const best = bestWorkingSet(sets, pullup);
    expect(best?.actualReps).toBe(12);

    const durationSnap = snapshot("duration", null, "Plank");
    expect(bestWorkingSet([makeSet({ durationSeconds: 45 }), makeSet({ durationSeconds: 90 })], durationSnap)?.durationSeconds).toBe(90);
    expect(e1rmUnsupportedReason(durationSnap)).not.toBeNull();

    const distanceSnap = snapshot("distance_duration", null, "Sled push");
    expect(
      bestWorkingSet(
        [
          makeSet({ distanceM: 30, durationSeconds: 20 }),
          makeSet({ distanceM: 40, durationSeconds: 25 }),
          makeSet({ distanceM: 100, durationSeconds: 30, completedAt: null }),
        ],
        distanceSnap,
      )?.distanceM,
    ).toBe(40);

    const workout = makeWorkout({ exercises: [makeExercise("pullup", pullup, sets)] });
    const summary = summarizeSession(workout);
    expect(summary.volumeKg).toBeNull();
    expect(summary.volumeExcludedSets).toBe(2);
  });
});

describe("analytics: muscle-group exposure", () => {
  it("counts completed normal sets with explicit primary/secondary weighting", () => {
    const workout = makeWorkout({
      id: "muscle-week",
      startAt: "2026-12-18T18:00:00.000Z",
      endAt: "2026-12-18T19:00:00.000Z",
      exercises: [
        makeExercise(
          "bench",
          BENCH,
          [
            makeSet({ id: "bench-1", actualLoadKg: 80, actualReps: 5 }),
            makeSet({ id: "bench-2", actualLoadKg: 80, actualReps: 5, setIndex: 1 }),
            makeSet({ id: "bench-warmup", setType: "warmup" }),
            makeSet({ id: "bench-incomplete", completedAt: null, setIndex: 3 }),
            makeSet({ id: "bench-drop", setType: "drop", setIndex: 4 }),
          ],
          { primaryMuscles: ["Chest"], secondaryMuscles: ["Triceps", "Chest"] },
        ),
        makeExercise(
          "custom-back",
          snapshot("load", "total", "Custom row"),
          [makeSet({ id: "row-1", actualLoadKg: 60, actualReps: 8 })],
          { primaryMuscles: ["Back"], secondaryMuscles: ["Biceps"] },
        ),
        makeExercise(
          "unknown",
          snapshot("load", "total", "Unmapped lift"),
          [makeSet({ id: "unknown-1", actualLoadKg: 20, actualReps: 10 })],
        ),
      ],
    });

    const result = buildMuscleExposure([workout], "UTC", {
      weeks: 12,
      now: new Date("2026-12-20T12:00:00.000Z"),
    });
    const group = (name: string) => result.groups.find((item) => item.name === name)!;
    expect(result.weeks).toHaveLength(12);
    expect(group("Chest").primarySetEquivalents).toBe(2);
    expect(group("Chest").secondarySetEquivalents).toBe(0);
    expect(group("Triceps").totalSetEquivalents).toBe(1);
    expect(group("Back").totalSetEquivalents).toBe(1);
    expect(group("Biceps").totalSetEquivalents).toBe(0.5);
    expect(group("Chest").sessions).toBe(1);
    expect(group("Chest").lastTrainedDate).toBe("2026-12-18");
    expect(result.unmappedWorkingSets).toBe(1);
  });

  it("does not include abandoned, out-of-window or incomplete sessions", () => {
    const recent = makeWorkout({
      id: "recent",
      startAt: "2026-12-18T18:00:00.000Z",
      exercises: [
        makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 80, actualReps: 5 })], {
          primaryMuscles: ["Chest"],
        }),
      ],
    });
    const old = makeWorkout({
      id: "old",
      startAt: "2026-08-01T18:00:00.000Z",
      exercises: [
        makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 80, actualReps: 5 })], {
          primaryMuscles: ["Chest"],
        }),
      ],
    });
    const abandoned = makeWorkout({
      id: "abandoned",
      status: "abandoned",
      startAt: "2026-12-19T18:00:00.000Z",
      exercises: [
        makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 80, actualReps: 5 })], {
          primaryMuscles: ["Chest"],
        }),
      ],
    });
    const result = buildMuscleExposure([recent, old, abandoned], "UTC", {
      weeks: 12,
      now: new Date("2026-12-20T12:00:00.000Z"),
    });
    expect(result.groups.find((item) => item.name === "Chest")?.totalSetEquivalents).toBe(1);
  });

  it("uses the current account timezone for historical week grouping", () => {
    const workout = makeWorkout({
      id: "timezone-boundary",
      timezone: "UTC",
      startAt: "2026-12-20T23:30:00.000Z",
      exercises: [
        makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 80, actualReps: 5 })], {
          primaryMuscles: ["Chest"],
        }),
      ],
    });

    const result = buildMuscleExposure([workout], "Asia/Tokyo", {
      weeks: 1,
      now: new Date("2026-12-20T23:45:00.000Z"),
    });

    expect(result.weeks[0].weekStart).toBe("2026-12-21");
    expect(result.weeks[0].values.Chest).toBe(1);
    expect(result.groups.find((item) => item.name === "Chest")).toMatchObject({
      totalSetEquivalents: 1,
      lastTrainedDate: "2026-12-21",
    });
  });
});

describe("analytics: personal records and progress series", () => {
  it("computes PRs from working sets only and groups by comparable load convention", () => {
    const warmup = makeSet({ actualLoadKg: 100, actualReps: 2, setType: "warmup" });
    const w1 = makeWorkout({
      id: "w1",
      startAt: "2026-11-01T18:00:00.000Z",
      title: "Push A",
      exercises: [
        makeExercise("bench", BENCH, [warmup, makeSet({ actualLoadKg: 80, actualReps: 5, actualRpe: 8 })]),
        makeExercise("pullup", snapshot("reps", null, "Pull-up"), [makeSet({ actualReps: 8 })]),
      ],
    });
    const w2 = makeWorkout({
      id: "w2",
      startAt: "2026-11-05T18:00:00.000Z",
      title: "Push B",
      exercises: [
        makeExercise("bench", BENCH, [
          makeSet({ actualLoadKg: 90, actualReps: 3 }),
          makeSet({ actualLoadKg: 85, actualReps: 5 }),
        ]),
      ],
    });
    const perDumbbell = snapshot("load", "per_dumbbell", "Dumbbell press");
    const w3 = makeWorkout({
      id: "w3",
      startAt: "2026-11-08T18:00:00.000Z",
      title: "DB day",
      exercises: [
        makeExercise("bench", perDumbbell, [makeSet({ actualLoadKg: 30, actualReps: 6 })]),
      ],
    });
    const unknownConvention = snapshot("load", null, "Legacy lift");
    const w4 = makeWorkout({
      id: "w4",
      exercises: [makeExercise("legacy", unknownConvention, [makeSet({ actualLoadKg: 50, actualReps: 5 })])],
    });
    const abandoned = makeWorkout({
      id: "abandoned",
      status: "abandoned",
      endAt: null,
      exercises: [makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 150, actualReps: 5 })])],
    });
    const active = makeWorkout({
      id: "active",
      status: "active",
      endAt: null,
      exercises: [makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 160, actualReps: 5 })])],
    });

    const records = computePersonalRecords([w1, w2, w3, w4, abandoned, active]);
    // bench total, bench per_dumbbell, legacy null-convention, pull-up reps.
    expect(records).toHaveLength(4);

    const benchTotal = records.find((record) => record.key === exerciseComparableKey(w1.exercises[0]))!;
    expect(benchTotal.name).toBe("Barbell bench press");
    expect(benchTotal.comparable).toBe(true);
    expect(benchTotal.excludedSetCounts.warmup).toBe(1);
    expect(benchTotal.workingSetCount).toBe(3);
    expect(benchTotal.sessionCount).toBe(2);
    expect(benchTotal.bestSet?.set.actualLoadKg).toBe(90);
    expect(benchTotal.bestSet?.set.actualReps).toBe(3);
    expect(benchTotal.bestSet?.workoutId).toBe("w2");
    // 90×3 = 99 beats 80×5 = 93.33 and 85×5 = 99.17? 85*1.1667 = 99.17.
    expect(benchTotal.bestE1rm?.value).toBeCloseTo(85 * (1 + 5 / 30), 6);
    // Session w2 has the highest same-exercise volume (90×3 + 85×5 = 695).
    expect(benchTotal.bestVolume?.valueKg).toBe(90 * 3 + 85 * 5);
    expect(benchTotal.bestVolume?.workoutId).toBe("w2");

    const dumbbell = records.find((record) => record.key === exerciseComparableKey(w3.exercises[0]))!;
    expect(dumbbell.snapshot.convention).toBe("per_dumbbell");
    expect(dumbbell.bestE1rm?.value).toBeCloseTo(30 * (1 + 6 / 30), 6);
    expect(dumbbell.bestSet?.set.actualLoadKg).toBe(30);

    const legacy = records.find((record) => record.key === exerciseComparableKey(w4.exercises[0]))!;
    expect(legacy.comparable).toBe(false);
    expect(legacy.comparabilityNote).toContain("convention is unknown");
    expect(legacy.bestE1rm).toBeNull();
    expect(legacy.e1rmUnsupportedReason).not.toBeNull();
    expect(legacy.bestVolume).toBeNull();
    expect(legacy.volumeUnsupportedReason).not.toBeNull();

    const pullup = records.find((record) => record.snapshot.metric === "reps")!;
    expect(pullup.bestSet?.set.actualReps).toBe(8);
    expect(pullup.bestE1rm).toBeNull();
    expect(pullup.e1rmUnsupportedReason).not.toBeNull();

    const refs = listExerciseRefs([w1, w2, w3, w4, abandoned]);
    expect(refs).toHaveLength(4);
    expect(refs.find((ref) => ref.key === exerciseComparableKey(w1.exercises[0]))?.workoutCount).toBe(2);
  });

  it("collapses multiple sets and duplicate exercise entries into one observation per workout", () => {
    const w1 = makeWorkout({
      id: "w1",
      startAt: "2026-11-01T18:00:00.000Z",
      title: "Push A",
      endAt: "2026-11-01T19:00:00.000Z",
      exercises: [
        makeExercise("bench", BENCH, [
          makeSet({ actualLoadKg: 80, actualReps: 5 }),
          makeSet({ actualLoadKg: 80, actualReps: 4 }),
        ]),
        makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 90, actualReps: 2 })], { loggedPosition: 1 }),
      ],
    });
    const w2 = makeWorkout({
      id: "w2",
      startAt: "2026-11-05T18:00:00.000Z",
      title: "Push B",
      exercises: [makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 85, actualReps: 5 })])],
    });
    const draft = makeWorkout({
      id: "draft",
      status: "active",
      endAt: null,
      exercises: [makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 200, actualReps: 5 })])],
    });
    const incomplete = makeWorkout({
      id: "incomplete",
      status: "completed",
      endAt: null,
      exercises: [makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 200, actualReps: 5 })])],
    });

    const key = exerciseComparableKey(w1.exercises[0]);
    const progress = buildExerciseProgress([w1, w2, draft, incomplete], key)!;
    expect(progress.points).toHaveLength(2);
    expect(progress.points[0].workoutId).toBe("w1");
    expect(progress.points[0].workingSetCount).toBe(3);
    expect(progress.points[0].e1rm).toBeCloseTo(90 * (1 + 2 / 30), 6);
    expect(progress.points[0].volumeKg).toBe(80 * 5 + 80 * 4 + 90 * 2);
    expect(progress.points[0].totalReps).toBe(11);
    expect(progress.points[1].workoutId).toBe("w2");
    expect(progress.latestE1rm).toBeCloseTo(85 * (1 + 5 / 30), 6);
    expect(progress.bestE1rm).toBeCloseTo(Math.max(96, 85 * (1 + 5 / 30)), 6);
    expect(progress.e1rmUnsupportedReason).toBeNull();

    const pullupKey = "pullup|reps|unknown";
    const pullupWorkout = makeWorkout({
      id: "p1",
      exercises: [makeExercise("pullup", snapshot("reps", null, "Pull-up"), [makeSet({ actualReps: 10 })])],
    });
    const pullupProgress = buildExerciseProgress([pullupWorkout], pullupKey)!;
    expect(pullupProgress.points[0].e1rm).toBeNull();
    expect(pullupProgress.points[0].volumeKg).toBeNull();
    expect(pullupProgress.e1rmUnsupportedReason).not.toBeNull();
    expect(pullupProgress.volumeUnsupportedReason).not.toBeNull();
    expect(pullupProgress.latestE1rm).toBeNull();
  });

  it("filters progress points by an inclusive date-range start", () => {
    const older = benchWorkout({ id: "older", startAt: "2026-01-10T18:00:00.000Z", load: 70 });
    const recent = benchWorkout({ id: "recent", startAt: "2026-11-20T18:00:00.000Z", load: 85 });
    const key = exerciseComparableKey(older.exercises[0]);

    const allTime = buildExerciseProgress([older, recent], key)!;
    expect(allTime.sessionCount).toBe(2);

    const since = progressRangeStart("90", new Date("2026-12-01T12:00:00.000Z"))!;
    const windowed = buildExerciseProgress([older, recent], key, { since })!;
    expect(windowed.points.map((point) => point.workoutId)).toEqual(["recent"]);
    expect(windowed.sessionCount).toBe(1);
    expect(windowed.latestE1rm).toBeCloseTo(85 * (1 + 5 / 30), 6);

    const empty = buildExerciseProgress([older], key, {
      since: progressRangeStart("30", new Date("2026-12-01T12:00:00.000Z")),
    });
    expect(empty).toBeNull();
  });
});

describe("analytics: progress date-range presets", () => {
  const now = new Date("2026-12-19T12:00:00.000Z");

  it("normalizes unknown or missing range parameters to all time", () => {
    expect(normalizeProgressRange("30")).toBe("30");
    expect(normalizeProgressRange("365")).toBe("365");
    expect(normalizeProgressRange("all")).toBe("all");
    expect(normalizeProgressRange(undefined)).toBe("all");
    expect(normalizeProgressRange("7")).toBe("all");
    expect(normalizeProgressRange("bogus")).toBe("all");
  });

  it("computes inclusive start bounds only for finite ranges", () => {
    expect(progressRangeStart("all", now)).toBeNull();
    expect(progressRangeStart("30", now)?.toISOString()).toBe("2026-11-19T12:00:00.000Z");
    expect(progressRangeStart("90", now)?.toISOString()).toBe("2026-09-20T12:00:00.000Z");
    expect(progressRangeStart("180", now)?.toISOString()).toBe("2026-06-22T12:00:00.000Z");
    expect(progressRangeStart("365", now)?.toISOString()).toBe("2025-12-19T12:00:00.000Z");
  });

  it("labels every preset and falls back to all time", () => {
    expect(PROGRESS_RANGE_OPTIONS.map((option) => option.value)).toEqual([
      "all",
      "30",
      "90",
      "180",
      "365",
    ]);
    expect(progressRangeLabel("90")).toBe("Last 90 days");
    expect(progressRangeLabel("all")).toBe("All time");
  });
});

describe("analytics: previous-session comparison", () => {
  it("compares each exercise with the most recent earlier comparable completed session", () => {
    const first = makeWorkout({
      id: "first",
      title: "Push A",
      startAt: "2026-11-01T18:00:00.000Z",
      exercises: [makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 80, actualReps: 5 })])],
    });
    const middle = makeWorkout({
      id: "middle",
      title: "Push B",
      startAt: "2026-11-08T18:00:00.000Z",
      exercises: [
        makeExercise("bench", BENCH, [
          makeSet({ actualLoadKg: 85, actualReps: 5 }),
          makeSet({ actualLoadKg: 85, actualReps: 4 }),
          makeSet({ actualLoadKg: 100, actualReps: 5, setType: "warmup" }),
        ]),
        makeExercise("row", snapshot("load", "total", "Barbell row"), [
          makeSet({ actualLoadKg: 60, actualReps: 8 }),
        ]),
      ],
    });
    const current = makeWorkout({
      id: "current",
      title: "Push C",
      startAt: "2026-11-15T18:00:00.000Z",
      exercises: [
        makeExercise("bench", BENCH, [
          makeSet({ actualLoadKg: 90, actualReps: 5 }),
          makeSet({ actualLoadKg: 90, actualReps: 4 }),
          makeSet({ actualLoadKg: 90, actualReps: 3 }),
        ]),
      ],
    });
    const later = makeWorkout({
      id: "later",
      title: "Push D",
      startAt: "2026-11-22T18:00:00.000Z",
      exercises: [makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 120, actualReps: 5 })])],
    });
    const abandoned = makeWorkout({
      id: "abandoned",
      title: "Abandoned",
      status: "abandoned",
      endAt: null,
      startAt: "2026-11-12T18:00:00.000Z",
      exercises: [makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 130, actualReps: 5 })])],
    });
    const active = makeWorkout({
      id: "active",
      title: "Active",
      status: "active",
      endAt: null,
      startAt: "2026-11-13T18:00:00.000Z",
      exercises: [makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 140, actualReps: 5 })])],
    });
    const noWorkingSets = makeWorkout({
      id: "warmups-only",
      title: "Warm-ups",
      startAt: "2026-11-14T18:00:00.000Z",
      exercises: [
        makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 40, actualReps: 10, setType: "warmup" })]),
      ],
    });

    const comparisons = compareWorkoutWithPrevious(
      [first, middle, current, later, abandoned, active, noWorkingSets],
      "current",
    );
    expect(comparisons).toHaveLength(1);

    const bench = comparisons[0];
    expect(bench.name).toBe("Barbell bench press");
    expect(bench.previous?.workoutId).toBe("middle");
    expect(bench.previous?.workoutTitle).toBe("Push B");
    expect(bench.previous?.workingSetCount).toBe(2);
    expect(bench.current.workingSetCount).toBe(3);
    expect(bench.workingSetDelta).toBe(1);
    // Current best Epley: 90×5 = 105. Previous: 85×5 = 99.17.
    expect(bench.current.e1rm).toBeCloseTo(105, 6);
    expect(bench.previous?.e1rm).toBeCloseTo(85 * (1 + 5 / 30), 6);
    expect(bench.e1rmDelta).toBeCloseTo(105 - 85 * (1 + 5 / 30), 6);
    // Current volume: 90×5 + 90×4 + 90×3 = 1080. Previous: 85×5 + 85×4 = 765.
    expect(bench.current.volumeKg).toBe(1080);
    expect(bench.previous?.volumeKg).toBe(765);
    expect(bench.volumeDeltaKg).toBe(315);
    expect(bench.e1rmUnsupportedReason).toBeNull();
    expect(bench.volumeUnsupportedReason).toBeNull();
  });

  it("reports first sessions, unsupported metrics and unknown conventions honestly", () => {
    const reps = snapshot("reps", null, "Pull-up");
    const unknownConvention = snapshot("load", null, "Legacy lift");
    const workout = makeWorkout({
      id: "current",
      startAt: "2026-11-20T18:00:00.000Z",
      exercises: [
        makeExercise("pullup", reps, [makeSet({ actualReps: 10 })]),
        makeExercise("legacy", unknownConvention, [makeSet({ actualLoadKg: 50, actualReps: 5 })]),
        makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 80, actualReps: 5 })]),
      ],
    });
    const earlier = makeWorkout({
      id: "earlier",
      startAt: "2026-11-10T18:00:00.000Z",
      exercises: [makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 75, actualReps: 5 })])],
    });
    // Same exercise with a different load convention is not comparable.
    const differentConvention = makeWorkout({
      id: "db",
      startAt: "2026-11-12T18:00:00.000Z",
      exercises: [
        makeExercise("legacy", snapshot("load", "per_dumbbell", "Legacy lift"), [
          makeSet({ actualLoadKg: 20, actualReps: 8 }),
        ]),
      ],
    });

    const comparisons = compareWorkoutWithPrevious([workout, earlier, differentConvention], "current");
    expect(comparisons).toHaveLength(3);

    const pullup = comparisons.find((entry) => entry.name === "Pull-up")!;
    expect(pullup.previous).toBeNull();
    expect(pullup.workingSetDelta).toBe(0);
    expect(pullup.current.e1rm).toBeNull();
    expect(pullup.current.volumeKg).toBeNull();
    expect(pullup.e1rmUnsupportedReason).not.toBeNull();
    expect(pullup.volumeUnsupportedReason).not.toBeNull();

    const legacy = comparisons.find((entry) => entry.name === "Legacy lift")!;
    expect(legacy.previous).toBeNull();
    expect(legacy.e1rmUnsupportedReason).toContain("convention");
    expect(legacy.volumeUnsupportedReason).toContain("convention");

    const bench = comparisons.find((entry) => entry.name === "Barbell bench press")!;
    expect(bench.previous?.workoutId).toBe("earlier");
    expect(bench.e1rmDelta).not.toBeNull();
    expect(bench.volumeDeltaKg).toBe(80 * 5 - 75 * 5);
  });

  it("returns nothing for unknown workouts and ignores workouts without working sets", () => {
    const workout = makeWorkout({
      id: "current",
      startAt: "2026-11-20T18:00:00.000Z",
      exercises: [
        makeExercise("bench", BENCH, [
          makeSet({ actualLoadKg: 80, actualReps: 5, setType: "warmup" }),
          makeSet({ actualLoadKg: 80, actualReps: 5, completedAt: null }),
        ]),
      ],
    });
    expect(compareWorkoutWithPrevious([workout], "missing")).toEqual([]);
    expect(compareWorkoutWithPrevious([workout], "current")).toEqual([]);
  });
});

describe("analytics: read-only previous exercise references", () => {
  it("returns the latest earlier working sets by comparable key", () => {
    const older = makeWorkout({
      id: "older",
      title: "Push A",
      startAt: "2026-11-01T18:00:00.000Z",
      exercises: [makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 75, actualReps: 5 })])],
    });
    const latest = makeWorkout({
      id: "latest",
      title: "Push B",
      startAt: "2026-11-08T18:00:00.000Z",
      timezone: "America/New_York",
      exercises: [
        makeExercise("bench", BENCH, [
          makeSet({ actualLoadKg: 40, actualReps: 10, setType: "warmup" }),
          makeSet({ actualLoadKg: 82.5, actualReps: 6, actualRpe: 8 }),
          makeSet({ actualLoadKg: 82.5, actualReps: 5, setType: "failure" }),
        ]),
        makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 80, actualReps: 8 })], {
          loggedPosition: 1,
        }),
      ],
    });
    const warmupsOnly = makeWorkout({
      id: "warmups",
      title: "Light day",
      startAt: "2026-11-12T18:00:00.000Z",
      exercises: [
        makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 40, actualReps: 10, setType: "warmup" })]),
      ],
    });
    const active = makeWorkout({
      id: "active",
      title: "Current",
      status: "active",
      endAt: null,
      startAt: "2026-11-20T18:00:00.000Z",
      exercises: [makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 90, actualReps: 5 })])],
    });
    const abandoned = makeWorkout({
      id: "abandoned",
      title: "Abandoned",
      status: "abandoned",
      endAt: null,
      startAt: "2026-11-10T18:00:00.000Z",
      exercises: [makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 95, actualReps: 5 })])],
    });
    const future = makeWorkout({
      id: "future",
      title: "Future",
      startAt: "2026-11-25T18:00:00.000Z",
      exercises: [makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 100, actualReps: 5 })])],
    });

    const references = previousExerciseReferences(
      [older, latest, warmupsOnly, active, abandoned, future],
      { before: active.startAt, excludeWorkoutId: active.id },
    );
    const key = exerciseComparableKey(active.exercises[0]);
    expect(Object.keys(references)).toEqual([key]);
    const reference = references[key];
    expect(reference.workoutId).toBe("latest");
    expect(reference.workoutTitle).toBe("Push B");
    expect(reference.timezone).toBe("America/New_York");
    expect(reference.dateKey).toBe("2026-11-08");
    expect(reference.sets).toHaveLength(2);
    expect(reference.sets[0]).toEqual({
      actualLoadKg: 82.5,
      actualReps: 6,
      actualRpe: 8,
      durationSeconds: null,
      distanceM: null,
    });
    expect(reference.sets[1].actualLoadKg).toBe(80);
  });

  it("keeps load conventions separate and ignores invalid cutoffs", () => {
    const dbPress = makeWorkout({
      id: "db",
      startAt: "2026-11-01T18:00:00.000Z",
      exercises: [
        makeExercise("press", snapshot("load", "per_dumbbell", "Shoulder press"), [
          makeSet({ actualLoadKg: 25, actualReps: 8 }),
        ]),
      ],
    });
    const barbellPress = makeWorkout({
      id: "bb",
      startAt: "2026-11-02T18:00:00.000Z",
      exercises: [
        makeExercise("press", snapshot("load", "total", "Shoulder press"), [
          makeSet({ actualLoadKg: 50, actualReps: 5 }),
        ]),
      ],
    });
    const active = makeWorkout({
      id: "active",
      status: "active",
      endAt: null,
      startAt: "2026-11-20T18:00:00.000Z",
      exercises: [makeExercise("press", snapshot("load", "total", "Shoulder press"), [])],
    });
    const references = previousExerciseReferences([dbPress, barbellPress, active], {
      before: active.startAt,
    });
    expect(Object.keys(references)).toHaveLength(2);
    expect(Object.values(references).map((reference) => reference.workoutId).sort()).toEqual([
      "bb",
      "db",
    ]);
    expect(previousExerciseReferences([dbPress], { before: "not-a-date" })).toEqual({});
  });
});

describe("analytics: dates, timezones and frequency", () => {
  it("derives local dates, months and times in the captured timezone", () => {
    const instant = "2026-11-04T23:30:00.000Z";
    expect(localDateKey(instant, "UTC")).toBe("2026-11-04");
    expect(localDateKey(instant, "Asia/Tokyo")).toBe("2026-11-05");
    expect(localDateKey(instant, "Europe/Prague")).toBe("2026-11-05");
    expect(localMonthKey(instant, "Asia/Tokyo")).toBe("2026-11");
    expect(localTimeMinutes(instant, "UTC")).toBe(23 * 60 + 30);
    expect(localTimeMinutes(instant, "Asia/Tokyo")).toBe(8 * 60 + 30);
    expect(localDateKey("not-a-date", "UTC")).toBe("1970-01-01");
    expect(localDateKey(instant, "Not/AZone")).toBe("2026-11-04");
  });

  it("builds month grids and week groups with Monday starts", () => {
    expect(startOfWeekMonday("2026-12-17")).toBe("2026-12-14");
    expect(startOfWeekMonday("2026-12-20")).toBe("2026-12-14");
    expect(startOfWeekMonday("2026-12-21")).toBe("2026-12-21");
    expect(shiftMonthKey("2026-12", 1)).toBe("2027-01");
    expect(shiftMonthKey("2027-01", -1)).toBe("2026-12");
    const grid = buildMonthGrid("2026-12");
    expect(grid).toHaveLength(42);
    expect(grid[0]).toEqual({ dateKey: "2026-11-30", day: 30, inMonth: false });
    expect(grid.find((cell) => cell.dateKey === "2026-12-01")?.inMonth).toBe(true);
    expect(grid.some((cell) => cell.dateKey === "2026-12-31" && cell.inMonth)).toBe(true);
  });

  it("counts completed sessions per week and ignores abandoned or draft workouts", () => {
    const workouts = [
      benchWorkout({ id: "a", startAt: "2026-11-24T10:00:00.000Z" }),
      benchWorkout({ id: "b", startAt: "2026-12-01T10:00:00.000Z" }),
      benchWorkout({ id: "c", startAt: "2026-12-02T10:00:00.000Z" }),
      benchWorkout({ id: "d", startAt: "2026-12-17T10:00:00.000Z" }),
      benchWorkout({ id: "e", status: "abandoned", endAt: null, startAt: "2026-12-17T10:00:00.000Z" }),
      benchWorkout({ id: "f", startAt: "2026-12-17T10:00:00.000Z", timezone: "Asia/Tokyo" }),
    ];
    // 2026-12-17T10:00Z is 19:00 on Dec 17 in Tokyo, still the same week.
    const points = weeklyFrequency(workouts, "UTC", { weeks: 4, now: new Date("2026-12-17T12:00:00.000Z") });
    expect(points.map((point) => point.weekStart)).toEqual([
      "2026-11-23",
      "2026-11-30",
      "2026-12-07",
      "2026-12-14",
    ]);
    expect(points.map((point) => point.count)).toEqual([1, 2, 0, 2]);

    // Tokyo local date rolls a late-UTC Sunday session into Monday's week.
    const lateTokyo = benchWorkout({ id: "tokyo", startAt: "2026-12-13T16:00:00.000Z", timezone: "Asia/Tokyo" });
    expect(localDateKey(lateTokyo.startAt, lateTokyo.timezone)).toBe("2026-12-14");
    const tokyoPoints = weeklyFrequency([lateTokyo], "Asia/Tokyo", {
      weeks: 2,
      now: new Date("2026-12-17T12:00:00.000Z"),
    });
    expect(tokyoPoints.map((point) => point.count)).toEqual([0, 1]);
  });
});

describe("analytics: context explorer", () => {
  it("applies sample-size gating and reports missing context without guessing", () => {
    function caffeineWorkout(index: number, caffeineUsed: boolean | null, value: number) {
      return benchWorkout({
        id: `w-${index}`,
        startAt: new Date(Date.UTC(2026, 10, 1 + index, 18)).toISOString(),
        load: value,
        reps: 5,
        context: makeContext({ caffeineUsed }),
      });
    }
    const twoPerGroup = [
      caffeineWorkout(0, true, 80),
      caffeineWorkout(1, true, 84),
      caffeineWorkout(2, false, 70),
      caffeineWorkout(3, false, 74),
      caffeineWorkout(4, null, 90),
    ];
    const key = exerciseComparableKey(twoPerGroup[0].exercises[0]);
    const insufficient = buildContextExplorer(twoPerGroup, { exerciseKey: key, factorId: "caffeine" });
    expect(insufficient.status).toBe("Insufficient observations");
    expect(insufficient.difference).toBeNull();
    expect(insufficient.groups.map((group) => group.n)).toEqual([2, 2]);
    expect(insufficient.missingContext).toBe(1);
    expect(insufficient.eligibleObservations).toBe(5);
    expect(insufficient.rows.find((row) => row.workoutId === "w-4")?.groupLabel).toBe("Unknown");
    expect(insufficient.differencePercent).toBeNull();

    const threePerGroup = [
      ...twoPerGroup,
      caffeineWorkout(5, true, 88),
      caffeineWorkout(6, false, 68),
    ];
    const exploratory = buildContextExplorer(threePerGroup, { exerciseKey: key, factorId: "caffeine" });
    expect(exploratory.status).toBe("Exploratory comparison");
    expect(exploratory.groups.map((group) => group.n)).toEqual([3, 3]);
    // e1RM is Epley-scaled load, so medians are 84*(7/6) and 70*(7/6).
    const medianCaffeine = 84 * (1 + 5 / 30);
    const medianNoCaffeine = 70 * (1 + 5 / 30);
    expect(exploratory.groups[0].median).toBeCloseTo(medianCaffeine, 6);
    expect(exploratory.groups[1].median).toBeCloseTo(medianNoCaffeine, 6);
    expect(exploratory.difference).toBeCloseTo(medianCaffeine - medianNoCaffeine, 6);
    expect(exploratory.differencePercent).toBeCloseTo(((84 - 70) / 70) * 100, 6);
    expect(exploratory.differenceDenominatorLabel).toBe("No caffeine");
    expect(exploratory.groups[0].iqr).toBeNull();
    expect(exploratory.missingContext).toBe(1);

    const eightPerGroup = Array.from({ length: 16 }, (_, index) =>
      caffeineWorkout(index, index < 8, index < 8 ? 90 + index : 70 + (index - 8)),
    );
    const descriptive = buildContextExplorer(eightPerGroup, { exerciseKey: key, factorId: "caffeine" });
    expect(descriptive.status).toBe("Descriptive comparison");
    expect(descriptive.groups.map((group) => group.n)).toEqual([8, 8]);
    expect(descriptive.groups[0].iqr).not.toBeNull();
    expect(descriptive.missingContext).toBe(0);
    expect(descriptive.caveats.some((caveat) => caveat.includes("not proof"))).toBe(true);
  });

  it("classifies all required context factors and keeps unknown values outside groups", () => {
    const classify = (id: string, context: Record<string, unknown>) => {
      const factor = getFactor(id)!;
      return factor.classify({
        workoutTimeMinutes: 720,
        exercisePosition: 1,
        daysSincePreviousWorkout: null,
        ...context,
      });
    };
    expect(contextFactors.map((factor) => factor.id)).toEqual([
      "sleep_hours",
      "sleep_quality",
      "energy",
      "meal_timing",
      "meal_status",
      "caffeine",
      "stress",
      "soreness",
      "workout_time",
      "exercise_position",
      "days_since_previous",
    ]);
    expect(classify("sleep_hours", { sleepHours: 7 })).toBe(0);
    expect(classify("sleep_hours", { sleepHours: 6.9 })).toBe(1);
    expect(classify("sleep_hours", { sleepHours: null })).toBeNull();
    expect(classify("sleep_quality", { sleepQuality: 4 })).toBe(0);
    expect(classify("sleep_quality", { sleepQuality: 3 })).toBe(1);
    expect(classify("energy", { energy: 5 })).toBe(0);
    expect(classify("energy", { energy: 2 })).toBe(1);
    expect(classify("meal_timing", { mealTimingMinutes: 120 })).toBe(0);
    expect(classify("meal_timing", { mealTimingMinutes: 121 })).toBe(1);
    expect(classify("meal_status", { mealStatus: "light" })).toBe(0);
    expect(classify("meal_status", { mealStatus: "prefer_not_to_say" })).toBeNull();
    expect(classify("meal_status", { mealStatus: "not_eaten" })).toBe(1);
    expect(classify("caffeine", { caffeineUsed: true })).toBe(0);
    expect(classify("caffeine", { caffeineUsed: false })).toBe(1);
    expect(classify("caffeine", { caffeineUsed: null })).toBeNull();
    expect(classify("stress", { stress: 2 })).toBe(0);
    expect(classify("stress", { stress: 4 })).toBe(1);
    expect(classify("soreness", { soreness: 1 })).toBe(0);
    expect(classify("soreness", { soreness: 3 })).toBe(1);
    expect(classify("workout_time", { workoutTimeMinutes: 719 })).toBe(1);
    expect(classify("workout_time", { workoutTimeMinutes: 720 })).toBe(0);
    expect(classify("exercise_position", { exercisePosition: 1 })).toBe(0);
    expect(classify("exercise_position", { exercisePosition: 2 })).toBe(1);
    expect(classify("days_since_previous", { daysSincePreviousWorkout: 3 })).toBe(0);
    expect(classify("days_since_previous", { daysSincePreviousWorkout: 2.9 })).toBe(1);
    expect(classify("days_since_previous", { daysSincePreviousWorkout: null })).toBeNull();
  });

  it("uses one summarized observation per workout, filters sets, and reports exclusions", () => {
    const routineA = "11111111-1111-4111-8111-111111111111";
    const routineB = "22222222-2222-4222-8222-222222222222";
    const w1 = makeWorkout({
      id: "w1",
      startAt: "2026-11-01T18:00:00.000Z",
      sourceRoutineId: routineA,
      title: "Push A",
      context: makeContext({ sleepHours: 8 }),
      exercises: [
        makeExercise("bench", BENCH, [
          makeSet({ actualLoadKg: 60, actualReps: 10, setType: "warmup" }),
          makeSet({ actualLoadKg: 80, actualReps: 5, actualRpe: 8 }),
          makeSet({ actualLoadKg: 85, actualReps: 3, actualRpe: 9 }),
        ]),
        // Duplicate entry of the same comparable exercise in the same session.
        makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 75, actualReps: 6, actualRpe: 7 })], {
          loggedPosition: 1,
        }),
      ],
    });
    const w2 = makeWorkout({
      id: "w2",
      startAt: "2026-11-05T08:00:00.000Z",
      sourceRoutineId: routineB,
      title: "Push B",
      context: makeContext({ sleepHours: 6 }),
      exercises: [
        makeExercise("squat", snapshot("load", "total", "Barbell back squat"), [makeSet({ actualLoadKg: 100, actualReps: 5 })]),
        makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 80, actualReps: 10, actualRpe: 7 })], {
          loggedPosition: 1,
        }),
      ],
    });
    const key = exerciseComparableKey(w1.exercises[0]);

    const all = buildContextExplorer([w1, w2], { exerciseKey: key, factorId: "sleep_hours" });
    expect(all.eligibleObservations).toBe(2);
    expect(all.groups.map((group) => group.n)).toEqual([1, 1]);
    expect(all.rows).toHaveLength(2);
    expect(all.rows.find((row) => row.workoutId === "w1")?.value).toBeCloseTo(85 * (1 + 3 / 30), 6);
    expect(all.rows.find((row) => row.workoutId === "w1")?.exercisePosition).toBe(1);
    expect(all.rows.find((row) => row.workoutId === "w2")?.exercisePosition).toBe(2);
    // w1 is 18:00 UTC (>=12:00), w2 is 08:00 (<12:00).
    expect(all.rows.find((row) => row.workoutId === "w1")?.workoutTimeLabel).toBe("18:00");
    expect(all.rows.find((row) => row.workoutId === "w2")?.workoutTimeLabel).toBe("08:00");
    // First workout has no previous session; w2 is 4 days after w1.
    expect(all.rows.find((row) => row.workoutId === "w1")?.daysSincePreviousWorkout).toBeNull();
    expect(all.rows.find((row) => row.workoutId === "w2")?.daysSincePreviousWorkout).toBeCloseTo(3.5833, 3);

    const byTime = buildContextExplorer([w1, w2], { exerciseKey: key, factorId: "workout_time" });
    expect(byTime.groups.map((group) => group.n)).toEqual([1, 1]);

    const positionFilter = buildContextExplorer([w1, w2], {
      exerciseKey: key,
      factorId: "exercise_position",
      filters: { position: "first" },
    });
    expect(positionFilter.eligibleObservations).toBe(1);
    expect(positionFilter.rows[0].workoutId).toBe("w1");
    expect(positionFilter.excludedRows.map((row) => row.workoutId)).toEqual(["w2"]);
    expect(positionFilter.excludedReasons[0]).toMatchObject({ reason: "position_filter", count: 1 });

    const routineFilter = buildContextExplorer([w1, w2], {
      exerciseKey: key,
      factorId: "sleep_hours",
      filters: { routine: routineA },
    });
    expect(routineFilter.eligibleObservations).toBe(1);
    expect(routineFilter.rows[0].workoutId).toBe("w1");
    expect(routineFilter.excludedReasons[0].reason).toBe("routine_filter");
    // Two saved routines without snapshot titles are disambiguated by id.
    expect(routineFilter.routineOptions.map((option) => option.value).sort()).toEqual([routineA, routineB]);
    expect(routineFilter.routineOptions.every((option) => option.label.startsWith("Saved routine ("))).toBe(true);

    // Rep-range filter narrows the sets, so w2's 10-rep set is excluded in w2, and w1 uses only 3-rep set.
    const lowReps = buildContextExplorer([w1, w2], {
      exerciseKey: key,
      factorId: "sleep_hours",
      outcomeId: "e1rm",
      filters: { repMin: 3, repMax: 5 },
    });
    // w1 has 80×5 and 85×3 eligible (plus 75×6 excluded); w2's only set is 10 reps.
    expect(lowReps.eligibleObservations).toBe(1);
    expect(lowReps.rows[0].workoutId).toBe("w1");
    expect(lowReps.rows[0].workingSetCountUsed).toBe(2);
    expect(lowReps.rows[0].value).toBeCloseTo(85 * (1 + 3 / 30), 6);
    expect(lowReps.excludedRows[0].reason).toBe("rep_range_filter");

    const highRpe = buildContextExplorer([w1, w2], {
      exerciseKey: key,
      factorId: "sleep_hours",
      filters: { rpeMin: 8.5, rpeMax: 10 },
    });
    expect(highRpe.eligibleObservations).toBe(1);
    expect(highRpe.rows[0].workoutId).toBe("w1");
    expect(highRpe.rows[0].workingSetCountUsed).toBe(1);
    expect(highRpe.excludedRows[0].reason).toBe("rpe_range_filter");
  });

  it("reports unsupported outcomes and unsupported metrics honestly", () => {
    const pullup = snapshot("reps", null, "Pull-up");
    const workout = makeWorkout({
      exercises: [makeExercise("pullup", pullup, [makeSet({ actualReps: 10 })])],
    });
    const key = exerciseComparableKey(workout.exercises[0]);

    expect(outcomesForMetric("reps").map((outcome) => outcome.id)).toEqual(["best_reps", "total_reps"]);
    const unsupported = buildContextExplorer([workout], {
      exerciseKey: key,
      factorId: "sleep_hours",
      outcomeId: "e1rm",
    });
    expect(unsupported.supported).toBe(false);
    expect(unsupported.unsupportedReason).toContain("not supported");
    expect(unsupported.eligibleObservations).toBe(0);

    const fallback = buildContextExplorer([workout], { exerciseKey: key, factorId: "sleep_hours" });
    expect(fallback.supported).toBe(true);
    expect(fallback.outcomeId).toBe("total_reps");
    expect(fallback.rows[0].value).toBe(10);

    const unknownExercise = buildContextExplorer([workout], {
      exerciseKey: "missing|load|total",
      factorId: "sleep_hours",
    });
    expect(unknownExercise.exerciseFound).toBe(false);
    expect(unknownExercise.excludedWorkouts).toBe(0);
  });

  it("normalizes filter input safely and keeps sample vs real labels", () => {
    const options = [
      { value: "open", label: "Open session" },
      { value: "routine-1", label: "Push day" },
    ];
    expect(normalizeExplorerFilters({ routine: "missing", position: "nope", repMin: "-1", rpeMax: "99" }, options)).toEqual({
      routine: "all",
      position: "all",
      repMin: null,
      repMax: null,
      rpeMin: null,
      rpeMax: null,
    });
    expect(normalizeExplorerFilters({ routine: "routine-1", position: "later", repMin: "5", repMax: "8", rpeMin: "7", rpeMax: "9.5" }, options)).toEqual({
      routine: "routine-1",
      position: "later",
      repMin: 5,
      repMax: 8,
      rpeMin: 7,
      rpeMax: 9.5,
    });

    const samples = loadSampleWorkouts();
    expect(samples).toHaveLength(12);
    expect(samples.every((workout) => workout.source === "sample")).toBe(true);
    const sampleKey = exerciseComparableKey(samples[0].exercises[0]);
    const explorer = buildContextExplorer(samples, {
      exerciseKey: sampleKey,
      factorId: "caffeine",
    });
    expect(explorer.status).toBe("Exploratory comparison");
    expect(explorer.groups.map((group) => group.n)).toEqual([6, 5]);
    expect(explorer.missingContext).toBe(1);
    expect(explorer.difference).not.toBeNull();
    expect(explorer.rows.every((row) => row.source === "sample")).toBe(true);

    const real = benchWorkout({
      context: makeContext({ caffeineUsed: true }),
    });
    const realExplorer = buildContextExplorer([real, ...twoRealCaffeineSessions()], {
      exerciseKey: exerciseComparableKey(real.exercises[0]),
      factorId: "caffeine",
    });
    expect(realExplorer.rows.every((row) => row.source === "real")).toBe(true);
  });

  function twoRealCaffeineSessions(): AnalyticsWorkout[] {
    return [1, 2].map((index) =>
      benchWorkout({
        id: `real-${index}`,
        startAt: `2026-11-0${index + 1}T18:00:00.000Z`,
        context: makeContext({ caffeineUsed: false }),
      }),
    );
  }
});

describe("history filtering helpers", () => {
  const routine = "33333333-3333-4333-8333-333333333333";
  const workouts = [
    benchWorkout({
      id: "oct",
      title: "Push day",
      startAt: "2026-10-31T23:30:00.000Z",
      timezone: "Asia/Tokyo", // local November 1
      sourceRoutineId: routine,
      context: makeContext({ energy: 4 }),
    }),
    benchWorkout({
      id: "nov",
      title: "Pull day",
      startAt: "2026-11-10T18:00:00.000Z",
      exercises: [makeExercise("row", snapshot("load", "total", "Barbell row"), [makeSet({ actualLoadKg: 70, actualReps: 8 })])],
    }),
    benchWorkout({
      id: "abandoned",
      title: "Skipped session",
      status: "abandoned",
      endAt: null,
      startAt: "2026-11-12T18:00:00.000Z",
    }),
  ];

  it("normalizes URL query parameters and filters by local month, search and status", () => {
    expect(normalizeHistoryQuery({}, "2026-12")).toEqual({
      query: "",
      status: "completed",
      month: "2026-12",
      calendarMonth: "2026-12",
    });
    expect(normalizeHistoryQuery({ status: "abandoned", month: "all", q: "  row  " }, "2026-12")).toEqual({
      query: "row",
      status: "abandoned",
      month: "all",
      calendarMonth: "2026-12",
    });
    expect(normalizeHistoryQuery({ month: "bad", status: "weird" }, "2026-12")).toMatchObject({
      status: "completed",
      month: "2026-12",
    });

    const november = filterHistoryWorkouts(workouts, { query: "", status: "completed", month: "2026-11" });
    expect(november.map((workout) => workout.id)).toEqual(["nov", "oct"]);

    const searchRow = filterHistoryWorkouts(workouts, { query: "row", status: "completed", month: "all" });
    expect(searchRow.map((workout) => workout.id)).toEqual(["nov"]);

    const searchRoutine = filterHistoryWorkouts(workouts, { query: "push", status: "completed", month: "all" });
    expect(searchRoutine.map((workout) => workout.id)).toEqual(["oct"]);

    const abandoned = filterHistoryWorkouts(workouts, { query: "", status: "abandoned", month: "all" });
    expect(abandoned.map((workout) => workout.id)).toEqual(["abandoned"]);

    const grouped = sessionsByLocalDate(november);
    expect(grouped.get("2026-11-10")?.map((workout) => workout.id)).toEqual(["nov"]);
    expect(grouped.get("2026-11-01")?.map((workout) => workout.id)).toEqual(["oct"]);
  });
});
