import { describe, expect, it } from "vitest";
import {
  buildDemoProgramWorkouts,
  DEMO_NOW_ISO,
  DEMO_TIMEZONE,
  DEMO_WEEK_COUNT,
} from "@/fixtures/sample-program";
import { buildContextExplorer } from "@/lib/analytics/context";
import { listExerciseRefs, summarizeSession } from "@/lib/analytics/engine";
import { exerciseComparableKey } from "@/lib/analytics/engine";

describe("enriched synthetic demo program", () => {
  const workouts = buildDemoProgramWorkouts();

  it("is deterministic, strictly fictional and isolated from real data", () => {
    const again = buildDemoProgramWorkouts();
    expect(again).toEqual(workouts);
    expect(workouts.length).toBe(33);
    expect(new Set(workouts.map((workout) => workout.id)).size).toBe(workouts.length);
    for (const workout of workouts) {
      expect(workout.id.startsWith("sample-")).toBe(true);
      expect(workout.source).toBe("sample");
      expect(workout.status).toBe("completed");
      expect(workout.timezone).toBe(DEMO_TIMEZONE);
      expect(workout.startAt < DEMO_NOW_ISO).toBe(true);
    }
  });

  it("spans multiple weeks and exercises with a realistic gap week", () => {
    const refs = listExerciseRefs(workouts);
    const names = refs.map((ref) => ref.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "Barbell bench press",
        "Barbell back squat",
        "Barbell deadlift",
        "Romanian deadlift",
        "Overhead press",
        "Barbell row",
        "Incline dumbbell press",
        "Pull-up",
        "Plank",
      ]),
    );
    const weeks = new Set(workouts.map((workout) => workout.startAt.slice(0, 10).slice(0, 7)));
    expect(weeks.size).toBeGreaterThanOrEqual(3);
    expect(DEMO_WEEK_COUNT).toBe(12);
    const sorted = workouts.slice().sort((a, b) => a.startAt.localeCompare(b.startAt));
    let maxGapDays = 0;
    for (let index = 1; index < sorted.length; index += 1) {
      const gap = (Date.parse(sorted[index].startAt) - Date.parse(sorted[index - 1].startAt)) / 86_400_000;
      maxGapDays = Math.max(maxGapDays, gap);
    }
    expect(maxGapDays).toBeGreaterThanOrEqual(7);
  });

  it("includes warm-up, failure, drop and incomplete sets plus unknown context values", () => {
    const sets = workouts.flatMap((workout) =>
      workout.exercises.flatMap((exercise) => exercise.sets),
    );
    expect(sets.some((set) => set.setType === "warmup")).toBe(true);
    expect(sets.some((set) => set.setType === "failure")).toBe(true);
    expect(sets.some((set) => set.setType === "drop")).toBe(true);
    expect(sets.some((set) => set.completedAt === null)).toBe(true);

    expect(workouts.filter((workout) => workout.context === null).length).toBe(1);
    const contexts = workouts
      .map((workout) => workout.context)
      .filter((context): context is NonNullable<typeof context> => context !== null);
    expect(contexts.some((context) => context.sleepHours === null)).toBe(true);
    expect(contexts.some((context) => context.energy === null)).toBe(true);
    expect(contexts.some((context) => context.caffeineUsed === null)).toBe(true);
    expect(contexts.some((context) => context.caffeineUsed === false)).toBe(true);
    expect(contexts.some((context) => context.caffeineUsed === true)).toBe(true);
    expect(contexts.some((context) => context.mealStatus === "prefer_not_to_say")).toBe(true);
    expect(contexts.some((context) => context.notes !== null)).toBe(true);
  });

  it("produces honest sample-size tiers through the shared context explorer", () => {
    const bench = listExerciseRefs(workouts).find((ref) => ref.name === "Barbell bench press");
    expect(bench).toBeDefined();
    const benchKey = bench!.key;

    // Bench press appears twice per training week, so sleep groups can reach the descriptive tier.
    const sleep = buildContextExplorer(workouts, {
      exerciseKey: benchKey,
      factorId: "sleep_hours",
      outcomeId: "e1rm",
    });
    expect(sleep.supported).toBe(true);
    expect(sleep.status).toBe("Descriptive comparison");
    expect(Math.min(...sleep.groups.map((group) => group.n))).toBeGreaterThanOrEqual(8);
    expect(sleep.difference).not.toBeNull();
    expect(sleep.missingContext).toBeGreaterThan(0);
    expect(sleep.caveats.join(" ")).toMatch(/not.*caus/i);

    // A single weekly exercise lands in the exploratory tier.
    const squat = listExerciseRefs(workouts).find((ref) => ref.name === "Barbell back squat");
    const squatSleep = buildContextExplorer(workouts, {
      exerciseKey: squat!.key,
      factorId: "sleep_hours",
      outcomeId: "e1rm",
    });
    expect(squatSleep.status).toBe("Exploratory comparison");
    expect(Math.min(...squatSleep.groups.map((group) => group.n))).toBeGreaterThanOrEqual(3);
    expect(Math.max(...squatSleep.groups.map((group) => group.n))).toBeLessThan(8);

    // Bodyweight exercise has no load, so load-based outcomes stay unsupported.
    const pullup = listExerciseRefs(workouts).find((ref) => ref.name === "Pull-up");
    const unsupported = buildContextExplorer(workouts, {
      exerciseKey: pullup!.key,
      factorId: "sleep_hours",
      outcomeId: "e1rm",
    });
    expect(unsupported.supported).toBe(false);
    expect(unsupported.difference).toBeNull();

    // Every session summary is internally consistent.
    for (const workout of workouts) {
      const summary = summarizeSession(workout);
      expect(summary.workingSets).toBeGreaterThan(0);
      expect(summary.durationSeconds).toBeGreaterThan(0);
    }
    expect(exerciseComparableKey(workouts[0].exercises[0])).toContain("squat");
  });
});
