import { describe, expect, it } from "vitest";
import {
  buildInsights,
  buildRepeatLoadPerformance,
  buildSessionDurationTrend,
  buildTrainingConsistency,
  sampleTier,
  sampleTierLabel,
} from "@/lib/analytics/insights";
import { buildDemoProgramWorkouts, DEMO_NOW_ISO, DEMO_TIMEZONE } from "@/fixtures/sample-program";
import type { AnalyticsExercise, AnalyticsSet, AnalyticsWorkout } from "@/lib/analytics/types";
import type { CheckInFields, ExerciseMetric, ExerciseSnapshot, LoadConvention } from "@/lib/types";

const BENCH: ExerciseSnapshot = {
  name: "Barbell bench press",
  equipment: "Barbell",
  metric: "load",
  convention: "total",
};
const PULLUP: ExerciseSnapshot = {
  name: "Pull-up",
  equipment: "Pull-up bar",
  metric: "reps",
  convention: null,
};

function snap(
  metric: ExerciseMetric,
  convention: LoadConvention | null = null,
  name = "Test exercise",
): ExerciseSnapshot {
  return { name, equipment: "Test", metric, convention };
}

function makeSet(overrides: Partial<AnalyticsSet> = {}): AnalyticsSet {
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

let sequence = 0;

function makeWorkout(
  overrides: Partial<AnalyticsWorkout> & { startAt?: string; durationMinutes?: number } = {},
): AnalyticsWorkout {
  sequence += 1;
  const startAt = overrides.startAt ?? "2026-11-02T18:00:00.000Z";
  const durationMinutes = overrides.durationMinutes ?? 60;
  return {
    id: overrides.id ?? `workout-${sequence}`,
    title: overrides.title ?? "Session",
    status: overrides.status ?? "completed",
    sourceRoutineId: overrides.sourceRoutineId ?? null,
    planSnapshot: overrides.planSnapshot ?? null,
    startAt,
    endAt:
      overrides.endAt === undefined
        ? new Date(new Date(startAt).getTime() + durationMinutes * 60_000).toISOString()
        : overrides.endAt,
    timezone: overrides.timezone ?? "UTC",
    context: overrides.context === undefined ? null : overrides.context,
    exercises: overrides.exercises ?? [],
    source: overrides.source ?? "real",
  };
}

function benchWorkout(
  startAt: string,
  load: number,
  reps: number,
  overrides: Partial<AnalyticsWorkout> & { context?: CheckInFields | null } = {},
): AnalyticsWorkout {
  return makeWorkout({
    ...overrides,
    startAt,
    exercises: [
      makeExercise("bench", BENCH, [makeSet({ actualLoadKg: load, actualReps: reps })]),
    ],
  });
}

describe("insights: shared sample-size policy", () => {
  it("uses n<3 insufficient, 3–7 exploratory and 8+ descriptive", () => {
    expect(sampleTier(0)).toBe("insufficient");
    expect(sampleTier(2)).toBe("insufficient");
    expect(sampleTier(3)).toBe("exploratory");
    expect(sampleTier(7)).toBe("exploratory");
    expect(sampleTier(8)).toBe("descriptive");
    expect(sampleTierLabel("insufficient")).toBe("Insufficient observations");
    expect(sampleTierLabel("exploratory")).toBe("Exploratory");
    expect(sampleTierLabel("descriptive")).toBe("Descriptive");
  });
});

describe("insights: session duration trend", () => {
  it("summarizes completed sessions, respects range and excludes abandoned/active workouts", () => {
    const workouts = [
      makeWorkout({ id: "a", startAt: "2026-10-01T10:00:00.000Z", durationMinutes: 90 }),
      makeWorkout({ id: "b", startAt: "2026-11-02T18:00:00.000Z", durationMinutes: 45 }),
      makeWorkout({ id: "c", startAt: "2026-11-04T18:00:00.000Z", durationMinutes: 60 }),
      makeWorkout({ id: "d", startAt: "2026-11-06T18:00:00.000Z", durationMinutes: 75 }),
      makeWorkout({ id: "e", startAt: "2026-11-07T18:00:00.000Z", status: "abandoned", durationMinutes: 20 }),
      makeWorkout({ id: "f", startAt: "2026-11-08T18:00:00.000Z", status: "active", endAt: null }),
    ];

    const all = buildSessionDurationTrend(workouts);
    expect(all.points.map((point) => point.workoutId)).toEqual(["a", "b", "c", "d"]);
    expect(all.n).toBe(4);
    expect(all.medianSeconds).toBe((60 + 75) * 60 / 2);
    expect(all.shortestSeconds).toBe(45 * 60);
    expect(all.longestSeconds).toBe(90 * 60);
    expect(all.status).toBe("exploratory");
    expect(all.statusLabel).toBe("Exploratory");

    const recent = buildSessionDurationTrend(workouts, {
      since: new Date("2026-10-15T00:00:00.000Z"),
    });
    expect(recent.points.map((point) => point.workoutId)).toEqual(["b", "c", "d"]);
    expect(recent.n).toBe(3);
    expect(recent.status).toBe("exploratory");
    expect(recent.medianSeconds).toBe(60 * 60);
    expect(recent.caveats.join(" ")).toMatch(/abandoned/i);
  });

  it("reports insufficient for small samples and exact date keys in session timezone", () => {
    const one = makeWorkout({
      id: "late",
      startAt: "2026-11-02T23:30:00.000Z",
      timezone: "Europe/Prague",
      durationMinutes: 50,
    });
    const trend = buildSessionDurationTrend([one]);
    expect(trend.n).toBe(1);
    expect(trend.status).toBe("insufficient");
    // 23:30 UTC on Nov 2 is 00:30 on Nov 3 in Prague (CET, UTC+1).
    expect(trend.points[0].dateKey).toBe("2026-11-03");
    expect(trend.points[0].durationSeconds).toBe(3000);
  });
});

describe("insights: training consistency", () => {
  it("computes active weeks, current streak and longest streak across calendar gaps", () => {
    const workouts = [
      // Weeks of Oct 5, Oct 12, Oct 19 (3-week streak), skip Oct 26, then Nov 2, Nov 9, Nov 16.
      makeWorkout({ id: "w1", startAt: "2026-10-05T10:00:00.000Z" }),
      makeWorkout({ id: "w2", startAt: "2026-10-13T10:00:00.000Z" }),
      makeWorkout({ id: "w3", startAt: "2026-10-21T10:00:00.000Z" }),
      makeWorkout({ id: "w4", startAt: "2026-11-03T10:00:00.000Z" }),
      makeWorkout({ id: "w5", startAt: "2026-11-10T10:00:00.000Z" }),
      makeWorkout({ id: "w6", startAt: "2026-11-10T16:00:00.000Z" }),
      makeWorkout({ id: "w7", startAt: "2026-11-17T10:00:00.000Z" }),
      makeWorkout({ id: "abandoned", startAt: "2026-11-18T10:00:00.000Z", status: "abandoned" }),
    ];
    const now = new Date("2026-11-19T12:00:00.000Z"); // Thursday of week Nov 16.

    const consistency = buildTrainingConsistency(workouts, "UTC", { now, windowWeeks: 4 });
    expect(consistency.totalSessions).toBe(7);
    expect(consistency.activeWeeks).toBe(6);
    expect(consistency.firstWeekStart).toBe("2026-10-05");
    expect(consistency.longestStreakWeeks).toBe(3);
    expect(consistency.currentStreakWeeks).toBe(3);
    expect(consistency.windowPoints.map((point) => point.weekStart)).toEqual([
      "2026-10-26",
      "2026-11-02",
      "2026-11-09",
      "2026-11-16",
    ]);
    expect(consistency.windowPoints.map((point) => point.count)).toEqual([0, 1, 2, 1]);
    expect(consistency.windowSessions).toBe(4);
    expect(consistency.windowActiveWeeks).toBe(3);
    expect(consistency.status).toBe("exploratory");
    expect(consistency.definitions.join(" ")).toMatch(/Monday through Sunday/);
  });

  it("counts the current streak from the previous week when the current week is still empty", () => {
    const workouts = [
      makeWorkout({ id: "a", startAt: "2026-11-02T10:00:00.000Z" }),
      makeWorkout({ id: "b", startAt: "2026-11-09T10:00:00.000Z" }),
    ];
    const consistency = buildTrainingConsistency(workouts, "UTC", {
      now: new Date("2026-11-18T12:00:00.000Z"), // Wednesday, current week Nov 16 empty.
    });
    expect(consistency.currentStreakWeeks).toBe(2);
    expect(consistency.windowPoints[consistency.windowPoints.length - 1].count).toBe(0);
  });

  it("returns zero streaks and insufficient status without completed sessions", () => {
    const consistency = buildTrainingConsistency([], "Europe/Prague", {
      now: new Date("2026-11-19T12:00:00.000Z"),
    });
    expect(consistency.totalSessions).toBe(0);
    expect(consistency.currentStreakWeeks).toBe(0);
    expect(consistency.longestStreakWeeks).toBe(0);
    expect(consistency.status).toBe("insufficient");
    expect(consistency.windowPoints).toHaveLength(8);
  });

  it("assigns weeks by the captured session timezone", () => {
    // Sunday 23:30 UTC is already Monday in Prague, so it belongs to the next week.
    const workouts = [
      makeWorkout({ id: "sunday", startAt: "2026-11-08T23:30:00.000Z", timezone: "Europe/Prague" }),
    ];
    const consistency = buildTrainingConsistency(workouts, "UTC", {
      now: new Date("2026-11-10T12:00:00.000Z"),
    });
    expect(consistency.firstWeekStart).toBe("2026-11-09");
    expect(consistency.currentStreakWeeks).toBe(1);
  });
});

describe("insights: repeat-load rep performance", () => {
  it("groups working sets by exact load with one observation per workout and gates comparisons", () => {
    const workouts = [
      // Two sessions at 80 kg -> insufficient (n=2), no earliest/latest.
      makeWorkout({
        id: "s1",
        startAt: "2026-11-02T18:00:00.000Z",
        exercises: [
          makeExercise("bench", BENCH, [
            makeSet({ setIndex: 0, actualLoadKg: 80, actualReps: 5 }),
            makeSet({ setIndex: 1, actualLoadKg: 80, actualReps: 8 }),
            makeSet({ setIndex: 2, actualLoadKg: 80, actualReps: 12, setType: "warmup" }),
            makeSet({ setIndex: 3, actualLoadKg: 80, actualReps: 11, setType: "drop" }),
            makeSet({ setIndex: 4, actualLoadKg: 80, actualReps: 9, setType: "failure" }),
            makeSet({ setIndex: 5, actualLoadKg: 80, actualReps: 20, completedAt: null }),
            makeSet({ setIndex: 6, actualLoadKg: 90, actualReps: 3 }),
          ]),
        ],
      }),
      makeWorkout({
        id: "s2",
        startAt: "2026-11-04T18:00:00.000Z",
        exercises: [
          makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 80, actualReps: 9 })]),
          // Duplicate entry in the same workout still contributes one 80 kg observation.
          makeExercise("bench", BENCH, [makeSet({ actualLoadKg: 80, actualReps: 6 })]),
          makeExercise("pullup", PULLUP, [makeSet({ actualReps: 10 })]),
        ],
      }),
      // Third session at 80 kg -> exploratory and earliest/latest computed.
      benchWorkout("2026-11-06T18:00:00.000Z", 80, 10, { id: "s3" }),
    ];

    const result = buildRepeatLoadPerformance(workouts);
    const at80 = result.groups.find((group) => group.exerciseName === "Barbell bench press" && group.loadKg === 80);
    expect(at80).toBeDefined();
    expect(at80!.n).toBe(3);
    expect(at80!.status).toBe("exploratory");
    expect(at80!.statusLabel).toBe("Exploratory");
    expect(at80!.observations.map((obs) => [obs.workoutId, obs.bestReps, obs.setCount])).toEqual([
      ["s1", 8, 2],
      ["s2", 9, 2],
      ["s3", 10, 1],
    ]);
    expect(at80!.earliest?.bestReps).toBe(8);
    expect(at80!.latest?.bestReps).toBe(10);
    expect(at80!.repChange).toBe(2);
    expect(at80!.percentChange).toBeCloseTo(25, 6);

    const at90 = result.groups.find((group) => group.exerciseName === "Barbell bench press" && group.loadKg === 90);
    expect(at90!.n).toBe(1);
    expect(at90!.status).toBe("insufficient");
    expect(at90!.earliest).toBeNull();
    expect(at90!.latest).toBeNull();
    expect(at90!.repChange).toBeNull();

    // Non-weighted exercises are not part of repeat-load reps.
    expect(result.groups.some((group) => group.snapshot.metric === "reps")).toBe(false);
    expect(result.caveats.join(" ")).toMatch(/warm-up/i);
  });

  it("reaches the descriptive tier at 8 sessions and respects date range filters", () => {
    const workouts = Array.from({ length: 8 }, (_, index) =>
      benchWorkout(
        `2026-11-${String(index + 1).padStart(2, "0")}T18:00:00.000Z`,
        80,
        5 + index,
        { id: `w${index}` },
      ),
    );
    const all = buildRepeatLoadPerformance(workouts);
    const group = all.groups.find((candidate) => candidate.loadKg === 80)!;
    expect(group.n).toBe(8);
    expect(group.status).toBe("descriptive");
    expect(group.statusLabel).toBe("Descriptive");
    expect(group.repChange).toBe(7);
    expect(group.percentChange).toBeCloseTo(140, 6);

    const recent = buildRepeatLoadPerformance(workouts, {
      since: new Date("2026-11-04T00:00:00.000Z"),
    });
    const recentGroup = recent.groups.find((candidate) => candidate.loadKg === 80)!;
    expect(recentGroup.n).toBe(5);
    expect(recentGroup.status).toBe("exploratory");
  });

  it("keeps different metrics and conventions in separate groups", () => {
    const weighted = snap("weighted_bodyweight", null, "Weighted pull-up");
    const workouts = [
      makeWorkout({
        startAt: "2026-11-02T18:00:00.000Z",
        exercises: [
          makeExercise("pullup", PULLUP, [makeSet({ actualLoadKg: 0, actualReps: 10 })]),
          makeExercise("weighted", weighted, [makeSet({ actualLoadKg: 10, actualReps: 5 })]),
          makeExercise("test-a", snap("load", "total", "Test exercise"), [makeSet({ actualLoadKg: 20, actualReps: 5 })]),
          makeExercise("test-a", snap("load", "per_dumbbell", "Test exercise"), [makeSet({ actualLoadKg: 20, actualReps: 5 })]),
        ],
      }),
    ];
    const result = buildRepeatLoadPerformance(workouts);
    expect(result.groups.some((group) => group.exerciseName === "Weighted pull-up" && group.loadKg === 10)).toBe(true);
    const testGroups = result.groups.filter((group) => group.exerciseName === "Test exercise");
    expect(testGroups).toHaveLength(2);
    expect(new Set(testGroups.map((group) => group.key)).size).toBe(2);
  });
});

describe("insights: traceable personalized insights", () => {
  it("derives deterministic insights with sample sizes, caveats and existing evidence references", () => {
    const demo = buildDemoProgramWorkouts();
    const ids = new Set(demo.map((workout) => workout.id));
    const now = new Date(DEMO_NOW_ISO);
    const insights = buildInsights(demo, { timezone: DEMO_TIMEZONE, now, units: "kg" });

    expect(buildInsights(demo, { timezone: DEMO_TIMEZONE, now, units: "kg" })).toEqual(insights);
    expect(insights.map((insight) => insight.kind)).toEqual(
      expect.arrayContaining(["consistency", "duration", "strength", "context"]),
    );
    for (const insight of insights) {
      expect(insight.statement.length).toBeGreaterThan(0);
      expect(insight.caveat.length).toBeGreaterThan(0);
      expect(insight.statusLabel).toBe(sampleTierLabel(insight.status));
      expect(insight.evidenceCount).toBe(insight.evidence.length);
      expect(insight.sampleSize).toBeGreaterThan(0);
      for (const evidence of insight.evidence) {
        expect(ids.has(evidence.workoutId)).toBe(true);
        expect(evidence.workoutId.startsWith("sample-")).toBe(true);
      }
      expect(insight.statement).not.toMatch(/will |predict|readiness score|proves|proven/i);
    }

    const consistency = insights.find((insight) => insight.kind === "consistency")!;
    expect(consistency.sampleSize).toBe(33);
    expect(consistency.evidence).toHaveLength(33);
    expect(consistency.statement).toMatch(/33 completed sessions/);
    expect(consistency.status).toBe("descriptive");

    const duration = insights.find((insight) => insight.kind === "duration")!;
    expect(duration.sampleSize).toBe(33);
    expect(duration.statement).toMatch(/Median completed session duration/);

    const strength = insights.find((insight) => insight.kind === "strength")!;
    expect(strength.title).toContain("Barbell bench press");
    expect(strength.statement).toMatch(/latest session vs/);
    expect(strength.sampleSize).toBeGreaterThanOrEqual(8);

    const context = insights.filter((insight) => insight.kind === "context");
    expect(context.length).toBeGreaterThanOrEqual(1);
    for (const insight of context) {
      expect(insight.statement).toMatch(/observational association/i);
      expect(insight.statement).not.toMatch(/caused|proves/i);
      expect(insight.evidence.every((entry) => !entry.detail?.startsWith("Unknown"))).toBe(true);
    }
  });

  it("keeps small samples insufficient and hides e1RM change under 3 sessions", () => {
    const workouts = [
      benchWorkout("2026-11-02T18:00:00.000Z", 80, 5, { id: "one" }),
      benchWorkout("2026-11-04T18:00:00.000Z", 85, 5, { id: "two" }),
    ];
    const insights = buildInsights(workouts, {
      timezone: "UTC",
      now: new Date("2026-11-05T12:00:00.000Z"),
    });
    const strength = insights.find((insight) => insight.kind === "strength")!;
    expect(strength.sampleSize).toBe(2);
    expect(strength.status).toBe("insufficient");
    expect(strength.statement).toMatch(/at least 3 comparable sessions/);
    expect(strength.statement).not.toMatch(/vs/);
    expect(strength.evidence).toHaveLength(2);

    const consistency = insights.find((insight) => insight.kind === "consistency")!;
    expect(consistency.status).toBe("insufficient");
    expect(consistency.statement).toMatch(/Only 2 completed sessions/);

    const duration = insights.find((insight) => insight.kind === "duration")!;
    expect(duration.status).toBe("insufficient");
    expect(duration.statement).toMatch(/at least 3 are needed/);

    // No check-ins, so no context insights are produced.
    expect(insights.some((insight) => insight.kind === "context")).toBe(false);
  });

  it("includes context insights only when known factor values exist and maps explorers' gating", () => {
    const checkIns = Array.from({ length: 8 }, (_, index) =>
      makeContext({
        sleepHours: index < 4 ? 8 : 6,
        caffeineUsed: index % 2 === 0,
      }),
    );
    const workouts = checkIns.map((context, index) =>
      benchWorkout(
        `2026-11-${String(index + 2).padStart(2, "0")}T18:00:00.000Z`,
        80,
        5 + (index % 4),
        { id: `ctx-${index}`, context },
      ),
    );
    // One workout with no check-in must stay out of both groups.
    workouts.push(benchWorkout("2026-11-12T18:00:00.000Z", 80, 6, { id: "ctx-none", context: null }));

    const insights = buildInsights(workouts, {
      timezone: "UTC",
      now: new Date("2026-11-13T12:00:00.000Z"),
    });
    const sleep = insights.find((insight) => insight.id.startsWith("context:") && insight.title.includes("Sleep"))!;
    expect(sleep).toBeDefined();
    expect(sleep.status).toBe("exploratory");
    expect(sleep.sampleSize).toBe(8);
    expect(sleep.statement).toMatch(/8 sessions with a known sleep duration value/);
    expect(sleep.statement).toMatch(/1 session with an unknown or missing sleep duration value/);
    expect(sleep.statement).toMatch(/observational association/i);
    expect(sleep.evidence).toHaveLength(8);

    const caffeine = insights.find((insight) => insight.title.includes("Caffeine"))!;
    expect(caffeine).toBeDefined();
    expect(caffeine.sampleSize).toBe(8);

    // Energy was never recorded -> no energy insight.
    expect(insights.some((insight) => insight.title.includes("Energy"))).toBe(false);
  });

  it("converts kg values for lb accounts without changing sample counts", () => {
    const workouts = Array.from({ length: 3 }, (_, index) =>
      benchWorkout(
        `2026-11-0${index + 2}T18:00:00.000Z`,
        100,
        5,
        { id: `lb-${index}` },
      ),
    );
    const kg = buildInsights(workouts, { timezone: "UTC", units: "kg", now: new Date("2026-11-10T12:00:00.000Z") });
    const lb = buildInsights(workouts, { timezone: "UTC", units: "lb", now: new Date("2026-11-10T12:00:00.000Z") });
    const kgStrength = kg.find((insight) => insight.kind === "strength")!;
    const lbStrength = lb.find((insight) => insight.kind === "strength")!;
    expect(kgStrength.statement).toContain("116.7 kg");
    expect(lbStrength.statement).toContain("257.2 lb");
    expect(lbStrength.sampleSize).toBe(kgStrength.sampleSize);
  });

  it("produces honest empty and insufficient states with no completed workouts", () => {
    const insights = buildInsights([], { timezone: "UTC", now: new Date("2026-11-10T12:00:00.000Z") });
    expect(insights.map((insight) => insight.kind)).toEqual(["consistency", "duration"]);
    for (const insight of insights) {
      expect(insight.status).toBe("insufficient");
      expect(insight.sampleSize).toBe(0);
      expect(insight.evidence).toEqual([]);
      expect(insight.evidenceCount).toBe(0);
    }
  });
});
