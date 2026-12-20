import { describe, expect, it } from "vitest";
import { buildDemoProgramWorkouts, DEMO_NOW_ISO, DEMO_TIMEZONE, DEMO_WEEK_COUNT } from "@/fixtures/sample-program";
import {
  buildExerciseProgress,
  exerciseComparableKey,
  listExerciseRefs,
} from "@/lib/analytics/engine";
import {
  buildDurationTrend,
  buildInsights,
  buildRepeatLoadRepPerformance,
  buildTrainingConsistency,
  describeSeconds,
  formatKg,
  sampleTier,
  SAMPLE_TIER_DEFINITIONS,
  SAMPLE_TIER_LABELS,
} from "@/lib/analytics/insights";
import type {
  AnalyticsExercise,
  AnalyticsSet,
  AnalyticsWorkout,
} from "@/lib/analytics/types";
import type { CheckInFields, ExerciseSnapshot, SetType } from "@/lib/types";

const BENCH: ExerciseSnapshot = {
  name: "Barbell bench press",
  equipment: "Barbell",
  metric: "load",
  convention: "total",
};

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
  exerciseId: string | null,
  snapshot: ExerciseSnapshot,
  sets: AnalyticsSet[],
  overrides: Partial<AnalyticsExercise> = {},
): AnalyticsExercise {
  return {
    id: overrides.id ?? `entry-${Math.random().toString(36).slice(2)}`,
    exerciseId,
    loggedPosition: overrides.loggedPosition ?? 0,
    snapshot,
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

function makeWorkout(
  overrides: Partial<AnalyticsWorkout> & { exercises?: AnalyticsExercise[] } = {},
): AnalyticsWorkout {
  const startAt = overrides.startAt ?? "2026-12-01T18:00:00.000Z";
  const startMs = new Date(startAt).getTime();
  return {
    id: overrides.id ?? `workout-${Math.random().toString(36).slice(2)}`,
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
  } = {},
): AnalyticsWorkout {
  return makeWorkout({
    ...overrides,
    exercises: overrides.exercises ?? [
      makeExercise("bench", BENCH, [
        makeSet({
          actualLoadKg: overrides.load ?? 80,
          actualReps: overrides.reps ?? 5,
        }),
      ]),
    ],
  });
}

describe("insights: sample-size tiers and formatting", () => {
  it("gates every analysis at fewer than 3, 3-7 and 8+ observations", () => {
    expect(sampleTier(0)).toBe("insufficient");
    expect(sampleTier(1)).toBe("insufficient");
    expect(sampleTier(2)).toBe("insufficient");
    expect(sampleTier(3)).toBe("exploratory");
    expect(sampleTier(7)).toBe("exploratory");
    expect(sampleTier(8)).toBe("descriptive");
    expect(sampleTier(50)).toBe("descriptive");
    expect(SAMPLE_TIER_DEFINITIONS.insufficient).toContain("Fewer than 3");
    expect(SAMPLE_TIER_DEFINITIONS.exploratory).toContain("3 to 7");
    expect(SAMPLE_TIER_DEFINITIONS.descriptive).toContain("8 or more");
    expect(SAMPLE_TIER_LABELS.insufficient).toBe("Insufficient observations");
    expect(SAMPLE_TIER_LABELS.exploratory).toBe("Exploratory");
    expect(SAMPLE_TIER_LABELS.descriptive).toBe("Descriptive");
  });

  it("formats durations and loads without inventing a zero for missing values", () => {
    expect(describeSeconds(0)).toBe("0 s");
    expect(describeSeconds(59)).toBe("59 s");
    expect(describeSeconds(60)).toBe("1 min 00 s");
    expect(describeSeconds(3661)).toBe("1 h 01 min");
    expect(formatKg(100)).toBe("100 kg");
    expect(formatKg(100, "lb")).toMatch(/ lb$/);
    expect(formatKg(100, "lb")).not.toBe("100 lb");
  });
});

describe("insights: session duration trend", () => {
  const now = new Date("2026-12-20T12:00:00.000Z");
  const workouts = [
    makeWorkout({
      id: "recent-long",
      title: "Recent long",
      startAt: "2026-12-19T10:00:00.000Z",
      endAt: "2026-12-19T11:30:00.000Z",
    }),
    makeWorkout({
      id: "recent-short",
      title: "Recent short",
      startAt: "2026-12-18T10:00:00.000Z",
      endAt: "2026-12-18T10:45:00.000Z",
    }),
    makeWorkout({
      id: "old-zone",
      title: "Old timezone",
      startAt: "2026-10-01T02:00:00.000Z",
      endAt: "2026-10-01T02:30:00.000Z",
      timezone: "America/New_York",
    }),
    makeWorkout({
      id: "missing-end",
      title: "Invalid finish",
      startAt: "2026-12-17T10:00:00.000Z",
      endAt: "not-a-timestamp",
    }),
    makeWorkout({
      id: "abandoned",
      title: "Abandoned",
      status: "abandoned",
      startAt: "2026-12-16T10:00:00.000Z",
      endAt: "2026-12-16T10:25:00.000Z",
    }),
  ];

  it("uses completed workouts only, keeps missing durations unknown and sorts chronologically", () => {
    const trend = buildDurationTrend(workouts, { now, range: "all" });
    expect(trend.points.map((point) => point.workoutId)).toEqual([
      "old-zone",
      "recent-short",
      "recent-long",
    ]);
    expect(trend.count).toBe(3);
    expect(trend.tier).toBe("exploratory");
    expect(trend.tierLabel).toBe("Exploratory");
    expect(trend.medianSeconds).toBe(2700);
    expect(trend.shortestSeconds).toBe(1800);
    expect(trend.longestSeconds).toBe(5400);
    expect(trend.excludedAbandoned).toBe(1);
    expect(trend.excludedMissingDuration).toBe(1);
    // Local date in the workout's timezone, not the UTC instant date.
    expect(trend.points[0].dateKey).toBe("2026-09-30");
    expect(trend.points[0].timezone).toBe("America/New_York");
    expect(trend.points.every((point) => point.durationSeconds > 0)).toBe(true);
  });

  it("applies date range presets and keeps excluded counts scoped to the range", () => {
    const trend = buildDurationTrend(workouts, { now, range: "30" });
    expect(trend.range).toBe("30");
    expect(trend.rangeLabel).toBe("Last 30 days");
    expect(trend.points.map((point) => point.workoutId)).toEqual(["recent-short", "recent-long"]);
    expect(trend.count).toBe(2);
    expect(trend.tier).toBe("insufficient");
    expect(trend.tierLabel).toBe("Insufficient observations");
    expect(trend.excludedMissingDuration).toBe(1);
    expect(trend.excludedAbandoned).toBe(1);
  });

  it("returns explicit empty values and an insufficient tier when nothing qualifies", () => {
    const trend = buildDurationTrend(
      [makeWorkout({ id: "only-abandoned", status: "abandoned", startAt: "2026-12-19T10:00:00.000Z" })],
      { now },
    );
    expect(trend.count).toBe(0);
    expect(trend.points).toEqual([]);
    expect(trend.medianSeconds).toBeNull();
    expect(trend.shortestSeconds).toBeNull();
    expect(trend.longestSeconds).toBeNull();
    expect(trend.tier).toBe("insufficient");
    expect(trend.excludedAbandoned).toBe(1);
    expect(trend.caveats.length).toBeGreaterThan(0);
  });
});

describe("insights: training consistency", () => {
  const now = new Date("2026-12-20T12:00:00.000Z"); // Sunday

  it("counts Monday-based active weeks, current and longest streaks, and excludes abandoned sessions", () => {
    const workouts = [
      makeWorkout({ id: "w1", startAt: "2026-11-24T18:00:00.000Z" }),
      makeWorkout({ id: "w2", startAt: "2026-12-01T18:00:00.000Z" }),
      makeWorkout({ id: "w3", startAt: "2026-12-08T18:00:00.000Z" }),
      makeWorkout({ id: "w4", startAt: "2026-12-15T18:00:00.000Z" }),
      makeWorkout({ id: "abandoned", status: "abandoned", startAt: "2026-12-16T18:00:00.000Z" }),
      makeWorkout({ id: "too-old", startAt: "2026-11-01T18:00:00.000Z" }),
    ];
    const consistency = buildTrainingConsistency(workouts, {
      timezone: "UTC",
      weeks: 4,
      now,
    });
    expect(consistency.weekly.map((point) => point.weekStart)).toEqual([
      "2026-11-23",
      "2026-11-30",
      "2026-12-07",
      "2026-12-14",
    ]);
    expect(consistency.weekly.map((point) => point.count)).toEqual([1, 1, 1, 1]);
    expect(consistency.totalSessions).toBe(4);
    expect(consistency.activeWeeks).toBe(4);
    expect(consistency.currentStreakWeeks).toBe(4);
    expect(consistency.longestStreakWeeks).toBe(4);
    expect(consistency.averageSessionsPerActiveWeek).toBe(1);
    expect(consistency.tier).toBe("exploratory");
    expect(consistency.definitions).toHaveLength(5);
    expect(consistency.definitions.join(" ")).toContain("Monday through Sunday");
    expect(consistency.caveats.join(" ")).toMatch(/not a readiness, recovery or performance score/i);
  });

  it("resets the current streak when the current week has no completed session and reports the longest run", () => {
    const workouts = [
      makeWorkout({ id: "w1", startAt: "2026-11-18T18:00:00.000Z" }),
      makeWorkout({ id: "w2", startAt: "2026-11-25T18:00:00.000Z" }),
      makeWorkout({ id: "w4", startAt: "2026-12-09T18:00:00.000Z" }),
    ];
    const consistency = buildTrainingConsistency(workouts, {
      timezone: "UTC",
      weeks: 5,
      now,
    });
    expect(consistency.weekly.map((point) => point.count)).toEqual([1, 1, 0, 1, 0]);
    expect(consistency.activeWeeks).toBe(3);
    expect(consistency.currentStreakWeeks).toBe(0);
    expect(consistency.longestStreakWeeks).toBe(2);
    expect(consistency.totalSessions).toBe(3);
  });

  it("uses the workout timezone to place a late UTC session in the correct local week", () => {
    // Sunday 23:30 UTC is Monday 00:30 in Prague, in the current week.
    const workouts = [
      makeWorkout({
        id: "prague-monday",
        startAt: "2026-12-13T23:30:00.000Z",
        timezone: "Europe/Prague",
      }),
    ];
    const consistency = buildTrainingConsistency(workouts, {
      timezone: "Europe/Prague",
      weeks: 2,
      now,
    });
    expect(consistency.weekly.map((point) => point.weekStart)).toEqual([
      "2026-12-07",
      "2026-12-14",
    ]);
    expect(consistency.weekly.map((point) => point.count)).toEqual([0, 1]);
    expect(consistency.currentStreakWeeks).toBe(1);
  });

  it("reports an empty history honestly with a null average", () => {
    const consistency = buildTrainingConsistency([], {
      timezone: "UTC",
      weeks: 4,
      now,
    });
    expect(consistency.totalSessions).toBe(0);
    expect(consistency.activeWeeks).toBe(0);
    expect(consistency.currentStreakWeeks).toBe(0);
    expect(consistency.longestStreakWeeks).toBe(0);
    expect(consistency.averageSessionsPerActiveWeek).toBeNull();
    expect(consistency.tier).toBe("insufficient");
  });
});

describe("insights: repeat-load rep performance", () => {
  function session(id: string, startAt: string, exercises: AnalyticsExercise[]): AnalyticsWorkout {
    return makeWorkout({ id, title: `Session ${id}`, startAt, exercises });
  }

  const workouts = [
    // Three sessions at exactly 80 kg plus one at 82.5 kg.
    session("s1", "2026-11-01T18:00:00.000Z", [
      makeExercise("bench", BENCH, [
        makeSet({ actualLoadKg: 80, actualReps: 5 }),
        makeSet({ actualLoadKg: 80, actualReps: 6 }),
        makeSet({ actualLoadKg: 80, actualReps: 20, setType: "warmup" }),
        makeSet({ actualLoadKg: 80, actualReps: 12, setType: "drop" }),
        makeSet({ actualLoadKg: 80, actualReps: 10, setType: "failure" }),
        makeSet({ actualLoadKg: 80, actualReps: 9, completedAt: null }),
      ]),
    ]),
    session("s2", "2026-11-08T18:00:00.000Z", [
      makeExercise("bench", BENCH, [
        makeSet({ actualLoadKg: 80, actualReps: 7 }),
        makeSet({ actualLoadKg: 82.5, actualReps: 5 }),
      ]),
    ]),
    session("s3", "2026-11-15T18:00:00.000Z", [
      // Duplicate exercise entries in one workout combine into one observation.
      makeExercise("bench", BENCH, [
        makeSet({ actualLoadKg: 80, actualReps: 8 }),
        makeSet({ actualLoadKg: 80, actualReps: 4 }),
      ]),
      makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 80, actualReps: 6 })]),
      // Unknown load convention is never auto-compared.
      makeExercise(
        "unknown-bench",
        { ...BENCH, name: "Unknown convention press", convention: null },
        [makeSet({ actualLoadKg: 80, actualReps: 5 })],
      ),
      // Warm-up-only exercise produces no repeat-load group.
      makeExercise("warmup-only", { ...BENCH, name: "Warmup only" }, [
        makeSet({ actualLoadKg: 40, actualReps: 10, setType: "warmup" }),
      ]),
      // Abandoned/incomplete sets are not working sets.
      makeExercise("incomplete-only", { ...BENCH, name: "Incomplete only" }, [
        makeSet({ actualLoadKg: 60, actualReps: 5, completedAt: null }),
      ]),
    ]),
    makeWorkout({
      id: "abandoned",
      title: "Session abandoned",
      status: "abandoned",
      startAt: "2026-11-16T18:00:00.000Z",
      exercises: [makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 80, actualReps: 50 })])],
    }),
  ];

  it("groups working sets by exact recorded load per session and withholds comparisons below 3 sessions", () => {
    const result = buildRepeatLoadRepPerformance(workouts, {
      exerciseKey: exerciseComparableKey({ exerciseId: "bench", snapshot: BENCH }),
    });
    expect(result.groups.map((group) => group.loadKg)).toEqual([80, 82.5]);
    expect(result.groups.map((group) => group.exerciseId)).toEqual(["bench", "bench"]);

    const eighty = result.groups[0];
    expect(eighty.sessionCount).toBe(3);
    expect(eighty.tier).toBe("exploratory");
    expect(eighty.tierLabel).toBe("Exploratory");
    expect(eighty.observations.map((observation) => observation.bestReps)).toEqual([6, 7, 8]);
    expect(eighty.observations.map((observation) => observation.workingSetCount)).toEqual([2, 1, 3]);
    expect(eighty.comparison).toEqual({
      earliestReps: 6,
      latestReps: 8,
      changeReps: 2,
      changePercent: 33.3,
    });
    expect(eighty.earliest?.workoutId).toBe("s1");
    expect(eighty.latest?.workoutId).toBe("s3");
    expect(eighty.caveat).toContain("3 to 7");

    const eightyTwo = result.groups[1];
    expect(eightyTwo.sessionCount).toBe(1);
    expect(eightyTwo.tier).toBe("insufficient");
    expect(eightyTwo.comparison).toBeNull();
    expect(eightyTwo.caveat).toContain("Fewer than 3");
    expect(result.definitions.join(" ")).toContain("exact recorded kg");
    expect(result.definitions.join(" ")).toContain("Warm-up, drop, failure and incomplete sets are excluded");
  });

  it("filters by exercise and since date without merging nearby loads", () => {
    const key = exerciseComparableKey({ exerciseId: "bench", snapshot: BENCH });
    const since = new Date("2026-11-14T00:00:00.000Z");
    const recent = buildRepeatLoadRepPerformance(workouts, { exerciseKey: key, since });
    expect(recent.groups).toHaveLength(1);
    expect(recent.groups[0].loadKg).toBe(80);
    expect(recent.groups[0].sessionCount).toBe(1);
    expect(recent.groups[0].comparison).toBeNull();

    const otherExercise = buildRepeatLoadRepPerformance(workouts, {
      exerciseKey: exerciseComparableKey({
        exerciseId: "squat",
        snapshot: { ...BENCH, name: "Barbell back squat" },
      }),
    });
    expect(otherExercise.groups).toEqual([]);
  });

  it("formats stored kg loads in the user's display units", () => {
    const kg = buildRepeatLoadRepPerformance(workouts, { units: "kg" });
    const lb = buildRepeatLoadRepPerformance(workouts, { units: "lb" });
    expect(kg.groups[0].caveat).toContain("80 kg");
    expect(lb.groups[0].caveat).toContain(" lb");
    expect(lb.groups[0].caveat).not.toContain("80 kg");
  });
});

describe("insights: traceable personalized insights", () => {
  const now = new Date("2026-12-20T12:00:00.000Z");

  function weeklyContextWorkouts(): AnalyticsWorkout[] {
    const dates = [
      "2026-10-25",
      "2026-11-01",
      "2026-11-08",
      "2026-11-15",
      "2026-11-22",
      "2026-11-29",
      "2026-12-06",
      "2026-12-13",
    ];
    return dates.map((date, index) =>
      benchWorkout({
        id: `week-${index + 1}`,
        title: `Week ${index + 1}`,
        startAt: `${date}T18:00:00.000Z`,
        endAt: `${date}T19:00:00.000Z`,
        load: 80 + index * 2.5,
        reps: 5,
        context:
          index === dates.length - 1
            ? makeContext({ sleepHours: null })
            : makeContext({ sleepHours: index % 2 === 0 ? 8 : 6 }),
      }),
    );
  }

  it("returns no insights until at least one workout is completed", () => {
    expect(buildInsights([], { now })).toEqual([]);
    expect(
      buildInsights(
        [
          makeWorkout({ id: "active", status: "active" }),
          makeWorkout({ id: "abandoned", status: "abandoned" }),
        ],
        { now },
      ),
    ).toEqual([]);
  });

  it("builds deterministic consistency, duration, e1RM and context insights tied to source sessions", () => {
    const workouts = weeklyContextWorkouts();
    const benchmarkKey =
      listExerciseRefs(workouts).find((ref) => ref.exerciseId === "bench")?.key ?? null;
    if (!benchmarkKey) throw new Error("Bench key missing");

    const options = {
      timezone: "UTC",
      now,
      weeks: 12,
      range: "all" as const,
      exerciseKey: benchmarkKey,
      contextFactorId: "sleep_hours" as const,
    };
    const insights = buildInsights(workouts, options);
    expect(buildInsights(workouts, options)).toEqual(insights);

    expect(insights.map((insight) => insight.kind)).toEqual([
      "consistency",
      "duration",
      "e1rm_change",
      "context_factor",
    ]);
    for (const insight of insights) {
      expect(insight.sampleSize).toBeGreaterThan(0);
      expect(insight.statusLabel).toBe(SAMPLE_TIER_LABELS[insight.tier]);
      expect(insight.evidence.length).toBeGreaterThan(0);
      expect(insight.definitions.length).toBeGreaterThan(0);
      expect(insight.caveats.length).toBeGreaterThan(0);
      expect(insight.summary.length).toBeGreaterThan(0);
      expect(insight.summary).not.toMatch(/\b(will|predicts?|predictions?)\b/i);
      for (const item of insight.evidence) {
        expect(workouts.some((workout) => workout.id === item.workoutId)).toBe(true);
        expect(item.date).toBe(workouts.find((workout) => workout.id === item.workoutId)?.startAt);
        expect(item.timezone).toBe("UTC");
        expect(item.detail.length).toBeGreaterThan(0);
      }
    }

    const consistency = insights.find((insight) => insight.kind === "consistency");
    expect(consistency?.sampleSize).toBe(8);
    expect(consistency?.tier).toBe("descriptive");
    expect(consistency?.evidence).toHaveLength(8);

    const duration = insights.find((insight) => insight.kind === "duration");
    expect(duration?.sampleSize).toBe(8);
    expect(duration?.tier).toBe("descriptive");
    expect(duration?.evidence).toHaveLength(8);

    const e1rm = insights.find((insight) => insight.kind === "e1rm_change");
    expect(e1rm?.sampleSize).toBe(8);
    expect(e1rm?.tier).toBe("descriptive");
    expect(e1rm?.summary).toContain("Epley estimate");
    expect(e1rm?.summary).toContain("not a tested max");
    expect(e1rm?.evidence).toHaveLength(8);

    const context = insights.find((insight) => insight.kind === "context_factor");
    expect(context?.sampleSize).toBe(7);
    expect(context?.tier).toBe("exploratory");
    expect(context?.summary).toContain("n=4");
    expect(context?.summary).toContain("n=3");
    expect(context?.summary).toContain("1 session had unknown or skipped context");
    expect(context?.summary).toContain("not proof of cause and effect");
    expect(context?.evidence).toHaveLength(7);
    expect(context?.evidence.some((item) => item.workoutId === "week-8")).toBe(false);
  });

  it("filters e1RM change and duration by progress range and withholds tiny-sample changes", () => {
    const workouts = weeklyContextWorkouts();
    const benchmarkKey =
      listExerciseRefs(workouts).find((ref) => ref.exerciseId === "bench")?.key ?? null;
    if (!benchmarkKey) throw new Error("Bench key missing");

    const week30 = buildInsights(workouts, {
      timezone: "UTC",
      now,
      range: "30",
      weeks: 12,
      exerciseKey: benchmarkKey,
    });
    const duration30 = week30.find((insight) => insight.kind === "duration");
    const e1rm30 = week30.find((insight) => insight.kind === "e1rm_change");
    expect(duration30?.sampleSize).toBe(4);
    expect(duration30?.tier).toBe("exploratory");
    expect(duration30?.evidence.map((item) => item.workoutId)).toEqual([
      "week-5",
      "week-6",
      "week-7",
      "week-8",
    ]);
    expect(e1rm30?.sampleSize).toBe(4);
    expect(e1rm30?.tier).toBe("exploratory");

    const small = buildInsights(workouts.slice(0, 2), {
      timezone: "UTC",
      now,
      weeks: 4,
      range: "all",
      exerciseKey: benchmarkKey,
      contextFactorId: "sleep_hours",
    });
    const smallE1rm = small.find((insight) => insight.kind === "e1rm_change");
    expect(smallE1rm?.sampleSize).toBe(2);
    expect(smallE1rm?.tier).toBe("insufficient");
    expect(smallE1rm?.summary).toContain("Fewer than 3 observations");
    expect(smallE1rm?.summary).not.toContain("earliest estimated 1RM");
  });

  it("keeps e1RM unsupported exercises honest instead of inventing a trend", () => {
    const plank: ExerciseSnapshot = {
      name: "Plank",
      equipment: "Bodyweight",
      metric: "duration",
      convention: null,
    };
    const workouts = Array.from({ length: 3 }, (_, index) =>
      makeWorkout({
        id: `plank-${index + 1}`,
        title: `Plank ${index + 1}`,
        startAt: `2026-12-${String(index + 1).padStart(2, "0")}T18:00:00.000Z`,
        exercises: [
          makeExercise("plank", plank, [
            makeSet({ durationSeconds: 60 + index * 5, actualLoadKg: null, actualReps: null }),
          ]),
        ],
      }),
    );
    const insights = buildInsights(workouts, {
      timezone: "UTC",
      now: new Date("2026-12-10T12:00:00.000Z"),
      range: "all",
      exerciseKey: listExerciseRefs(workouts)[0]?.key ?? null,
    });
    expect(insights.some((insight) => insight.kind === "e1rm_change")).toBe(false);
    expect(insights.some((insight) => insight.kind === "consistency")).toBe(true);
    expect(insights.some((insight) => insight.kind === "duration")).toBe(true);
    expect(buildExerciseProgress(workouts, listExerciseRefs(workouts)[0]?.key ?? "")).not.toBeNull();
  });

  it("traces every public demo insight and repeat-load group back to the 12-week sample fixture", () => {
    const workouts = buildDemoProgramWorkouts();
    const nowDate = new Date(DEMO_NOW_ISO);
    const benchKey =
      listExerciseRefs(workouts).find((ref) => ref.exerciseId === "bench")?.key ?? null;
    if (!benchKey) throw new Error("Demo bench key missing");

    const insights = buildInsights(workouts, {
      timezone: DEMO_TIMEZONE,
      now: nowDate,
      weeks: DEMO_WEEK_COUNT,
      range: "all",
      exerciseKey: benchKey,
      contextFactorId: "sleep_hours",
    });
    expect(insights.length).toBeGreaterThanOrEqual(4);
    const completedIds = new Set(workouts.filter((workout) => workout.status === "completed").map((workout) => workout.id));
    for (const insight of insights) {
      expect(insight.evidence.length).toBeGreaterThan(0);
      for (const item of insight.evidence) {
        expect(completedIds.has(item.workoutId)).toBe(true);
      }
    }
    expect(insights.find((insight) => insight.kind === "duration")?.sampleSize).toBe(33);

    const duration = buildDurationTrend(workouts, { now: nowDate, range: "all" });
    expect(duration.count).toBe(33);
    expect(duration.tier).toBe("descriptive");

    const consistency = buildTrainingConsistency(workouts, {
      timezone: DEMO_TIMEZONE,
      weeks: DEMO_WEEK_COUNT,
      now: nowDate,
    });
    expect(consistency.weeks).toBe(12);
    expect(consistency.activeWeeks).toBe(11);
    expect(consistency.weekly.some((point) => point.count === 0)).toBe(true);

    const repeatLoad = buildRepeatLoadRepPerformance(workouts, { exerciseKey: benchKey });
    expect(repeatLoad.groups.length).toBeGreaterThan(0);
    const compared = repeatLoad.groups.filter((group) => group.comparison !== null);
    expect(compared.length).toBeGreaterThan(0);
    for (const group of compared) {
      expect(group.sessionCount).toBeGreaterThanOrEqual(3);
      expect(group.tier).not.toBe("insufficient");
    }
  });
});
