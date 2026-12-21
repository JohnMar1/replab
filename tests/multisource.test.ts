import { describe, expect, it } from "vitest";
import {
  buildDailyTimeline,
  buildExerciseAnalytics,
  compareTrainingAndRestDays,
  exploreRelationship,
  parseMultisourceDataset,
} from "@/lib/analytics/multisource";
import {
  isE2eSyntheticDatasetAllowed,
  isLocalAnalyticsRequestAllowed,
} from "@/lib/analytics/local-access";

function fixture(): unknown {
  const days = Array.from({ length: 12 }, (_, index) => {
    const date = new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10);
    const workout = index >= 2 && index % 2 === 0;
    return {
      date,
      sleep: index === 3 ? {
        sessions: [{
          id: "overnight",
          start: `${date}T23:10:00+01:00`,
          end: `${new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)}T07:10:00+01:00`,
          duration_minutes: 480,
          asleep_minutes: 450,
          stage_minutes: { light: 220, deep: 100, rem: 130 },
          stages: [],
        }],
      } : null,
      nutrition: {
        energy_kcal: index === 5 ? null : 1800 + index * 100,
        protein_g: 80 + index * 2,
        carbs_g: null,
        fat_g: 50,
        food_entries: [],
      },
      steps: { mi_fitness: index === 4 ? null : 5000 + index * 100, phone_separate: 1000 },
      workouts: workout ? [{
        title: `Workout ${index}`,
        start: `${date}T16:00:00+01:00`,
        end: `${date}T17:00:00+01:00`,
        duration_minutes: 60,
        sets: [
          { exercise_title: "Squat", set_index: 0, set_type: "warmup", weight_kg: 50, reps: 5 },
          { exercise_title: "Squat", set_index: 1, set_type: "normal", weight_kg: 80 + index + (index === 6 ? 4 : 0), reps: 5 },
          { exercise_title: "Squat", set_index: 2, set_type: "drop", weight_kg: 60, reps: 8 },
        ],
      }] : [],
      weight_kg: index % 4 === 0 ? 75 + index / 10 : null,
    };
  });
  return {
    schema_version: 1,
    period: { start: "2026-01-01", end: "2026-01-12", inclusive: true, timezone: "Europe/Prague" },
    sources: ["Hevy", "Mi Fitness", "Kalorické Tabulky"],
    methodology: { null: "unknown" },
    days,
  };
}

describe("multisource analytics", () => {
  it("fails closed for local analytics unless request and canonical auth origins are loopback", () => {
    expect(isLocalAnalyticsRequestAllowed(false, "localhost:3000", "http://localhost:3000")).toBe(false);
    expect(isLocalAnalyticsRequestAllowed(true, null, "http://localhost:3000")).toBe(false);
    expect(isLocalAnalyticsRequestAllowed(true, "localhost:3000", "https://replab.example.com")).toBe(false);
    expect(isLocalAnalyticsRequestAllowed(true, "localhost:3000", "http://127.0.0.1:3100")).toBe(true);
    expect(isLocalAnalyticsRequestAllowed(true, "localhost:3000", "http://localhost:3000", true)).toBe(false);
    expect(isLocalAnalyticsRequestAllowed(true, "[::1]:3000", "http://localhost:3000")).toBe(true);
    expect(isLocalAnalyticsRequestAllowed(true, "localhost.evil.test", "http://localhost:3000")).toBe(false);
    expect(isLocalAnalyticsRequestAllowed(true, "localhost:3000/evil", "http://localhost:3000")).toBe(false);
    expect(isLocalAnalyticsRequestAllowed(true, "localhost:3000?next=evil", "http://localhost:3000")).toBe(false);
    expect(isLocalAnalyticsRequestAllowed(true, "localhost:3000", null)).toBe(false);
    expect(isLocalAnalyticsRequestAllowed(true, "localhost:3000", "ftp://localhost:3000")).toBe(false);
    expect(isLocalAnalyticsRequestAllowed(true, "localhost:3000", "http://localhost:3000/private")).toBe(false);
  });

  it("allows the production E2E exception only for the exact synthetic fixture", () => {
    const fixturePath = "C:/replab/fixtures/multisource-sample.json";
    expect(
      isE2eSyntheticDatasetAllowed(true, true, "true", fixturePath, fixturePath),
    ).toBe(true);
    expect(
      isE2eSyntheticDatasetAllowed(
        true,
        true,
        "true",
        "C:/private/replab-personal-export.json",
        fixturePath,
      ),
    ).toBe(false);
    expect(
      isE2eSyntheticDatasetAllowed(true, true, undefined, fixturePath, fixturePath),
    ).toBe(false);
    expect(
      isE2eSyntheticDatasetAllowed(true, false, "true", fixturePath, fixturePath),
    ).toBe(false);
    expect(
      isE2eSyntheticDatasetAllowed(false, true, "true", fixturePath, fixturePath),
    ).toBe(false);
  });

  it("validates the schema and preserves nullable measurements", () => {
    const result = parseMultisourceDataset(fixture());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dataset.days[5].nutrition?.energy_kcal).toBeNull();
    expect(result.dataset.days[4].steps?.mi_fitness).toBeNull();
    expect(parseMultisourceDataset({ days: [] })).toMatchObject({ ok: false });
    const invalidChronology = fixture() as {
      days: { workouts: { start: string; end: string | null }[] }[];
    };
    invalidChronology.days[2].workouts[0].end = "2026-01-03T15:00:00+01:00";
    expect(parseMultisourceDataset(invalidChronology)).toMatchObject({ ok: false });
    const unsupportedVersion = fixture() as { schema_version: number };
    unsupportedVersion.schema_version = 2;
    expect(parseMultisourceDataset(unsupportedVersion)).toMatchObject({ ok: false });
  });

  it("joins sources without adding separate step providers and attributes sleep to wake date", () => {
    const parsed = parseMultisourceDataset(fixture());
    if (!parsed.ok) throw new Error("fixture invalid");
    const timeline = buildDailyTimeline(parsed.dataset);
    expect(timeline).toHaveLength(12);
    expect(timeline[4].sleep).toHaveLength(1);
    expect(timeline[4].sleep[0].wakeDate).toBe(timeline[4].date);
    expect(timeline[4].steps).toMatchObject({ miFitness: null, phoneSeparate: 1000 });
    expect(timeline[4].rolling.steps7d).not.toBeNull();
  });

  it("uses declared source labels and neutral fallbacks instead of inventing provenance", () => {
    const raw = fixture() as {
      sources: string[];
      days: unknown[];
    };
    raw.sources = ["Workout archive", "Nutrition CSV", "Sleep journal", "Steps export", "Weight log"];
    const parsed = parseMultisourceDataset(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const timeline = buildDailyTimeline(parsed.dataset);
    expect(timeline[2].workouts[0].source).toBe("Workout archive");
    expect(timeline[2].workouts[0].sets[0].source).toBe("Workout archive");
    expect(timeline[1].nutritionSource).toBe("Nutrition CSV");
    expect(timeline[4].sleep[0].source).toBe("Sleep journal");
    expect(timeline[0].steps.source).toBe("Steps export");
    expect(timeline[0].weightSource).toBe("Weight log");
  });

  it("does not mistake a phone step source for the Mi Fitness source", () => {
    const raw = fixture() as {
      sources: string[];
    };
    raw.sources = ["Phone steps export", "Mi Fitness"];
    const parsed = parseMultisourceDataset(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(buildDailyTimeline(parsed.dataset)[0].steps.source).toBe("Mi Fitness");
  });

  it("orders workouts by absolute time when source timestamps use different offsets", () => {
    const raw = fixture() as {
      days: {
        workouts: {
          title: string;
          start: string;
          end: string;
          duration_minutes: number;
          sets: unknown[];
        }[];
      }[];
    };
    raw.days[2].workouts.push({
      title: "Earlier instant",
      start: "2026-01-03T14:30:00+02:00",
      end: "2026-01-03T15:00:00+02:00",
      duration_minutes: 30,
      sets: [],
    }, {
      title: "Later instant",
      start: "2026-01-03T14:00:00+01:00",
      end: "2026-01-03T14:30:00+01:00",
      duration_minutes: 30,
      sets: [],
    });
    const parsed = parseMultisourceDataset(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const titles = buildDailyTimeline(parsed.dataset)
      .find((day) => day.date === "2026-01-03")?.workouts.map((workout) => workout.title);
    expect(titles).toEqual(["Earlier instant", "Later instant", "Workout 2"]);
  });

  it("keeps a daily sleep total unknown when any session on that wake day is unknown", () => {
    const raw = fixture() as {
      days: {
        sleep: {
          sessions: {
            id: string;
            start: string;
            end: string;
            duration_minutes: number;
            asleep_minutes: number | null;
            stage_minutes: Record<string, number>;
            stages: unknown[];
          }[];
        } | null;
      }[];
    };
    raw.days[5].sleep = {
      sessions: [{
        id: "known-night",
        start: "2026-01-05T23:10:00+01:00",
        end: "2026-01-06T07:10:00+01:00",
        duration_minutes: 480,
        asleep_minutes: 450,
        stage_minutes: {},
        stages: [],
      }, {
        id: "unknown-nap",
        start: "2026-01-06T13:00:00+01:00",
        end: "2026-01-06T14:00:00+01:00",
        duration_minutes: 60,
        asleep_minutes: null,
        stage_minutes: {},
        stages: [],
      }],
    };
    const parsed = parseMultisourceDataset(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const timeline = buildDailyTimeline(parsed.dataset);
    expect(timeline[5].rolling.sleepMinutes7d).toBeCloseTo(450);
    expect(exploreRelationship(timeline, {
      exerciseName: "Squat",
      feature: "sleep_minutes",
      lagDays: 1,
    }).pairs.some((pair) => pair.date === "2026-01-07")).toBe(false);
  });

  it("merges repeated set keys even when they are inside one workout record", () => {
    const raw = fixture() as {
      days: {
        workouts: {
          sets: {
            exercise_title: string;
            set_index: number;
            set_type: string;
            weight_kg: number | null;
            reps: number | null;
          }[];
        }[];
      }[];
    };
    const sets = raw.days[2].workouts[0].sets;
    sets[1].reps = null;
    sets.push({ ...sets[1], reps: 5 });
    const parsed = parseMultisourceDataset(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.diagnostics.duplicateWorkoutSetKeys).toHaveLength(1);
    expect(parsed.diagnostics.duplicateWorkoutSetConflicts).toHaveLength(0);
    const workout = buildDailyTimeline(parsed.dataset).find((day) => day.date === "2026-01-03")?.workouts[0];
    expect(workout?.sets).toHaveLength(3);
    expect(workout?.sets.find((set) => set.set_index === 1)?.reps).toBe(5);
  });

  it("aggregates multiple sleep sessions by wake day before calculating rolling daily sleep", () => {
    const raw = fixture() as {
      days: {
        sleep: {
          sessions: {
            id: string;
            start: string;
            end: string;
            duration_minutes: number;
            asleep_minutes: number;
            stage_minutes: Record<string, number>;
            stages: unknown[];
          }[];
        } | null;
      }[];
    };
    raw.days[5].sleep = {
      sessions: [{
        id: "overnight-next-day",
        start: "2026-01-05T23:10:00+01:00",
        end: "2026-01-06T07:10:00+01:00",
        duration_minutes: 480,
        asleep_minutes: 450,
        stage_minutes: { light: 220, deep: 100, rem: 130 },
        stages: [],
      }, {
        id: "nap",
        start: "2026-01-06T13:00:00+01:00",
        end: "2026-01-06T14:00:00+01:00",
        duration_minutes: 60,
        asleep_minutes: 45,
        stage_minutes: {},
        stages: [],
      }],
    };
    const parsed = parseMultisourceDataset(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const timeline = buildDailyTimeline(parsed.dataset);
    expect(timeline[5].sleep).toHaveLength(2);
    expect(timeline[5].rolling.sleepMinutes7d).toBeCloseTo(472.5);
    expect(exploreRelationship(timeline, {
      exerciseName: "Squat",
      feature: "sleep_minutes",
      lagDays: 1,
    }).pairs.find((pair) => pair.date === "2026-01-07")?.x).toBe(495);
  });

  it("recognizes common sleep-stage labels when only interval records are available", () => {
    const raw = fixture() as {
      days: {
        sleep: {
          sessions: {
            stage_minutes: Record<string, number>;
            stages: { start: string; end: string; type: string }[];
          }[];
        } | null;
      }[];
    };
    raw.days[3].sleep!.sessions[0].stage_minutes = {};
    raw.days[3].sleep!.sessions[0].stages = [{
      start: "2026-01-05T01:00:00+01:00",
      end: "2026-01-05T02:40:00+01:00",
      type: "Deep sleep",
    }];
    const parsed = parseMultisourceDataset(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const result = exploreRelationship(buildDailyTimeline(parsed.dataset), {
      exerciseName: "Squat",
      feature: "sleep_deep_minutes",
      lagDays: 2,
    });
    expect(result.pairs.find((pair) => pair.date === "2026-01-07")?.x).toBe(100);
    raw.days[3].sleep!.sessions[0].stages[0].type = "unrecognized vendor stage";
    const unknownStages = parseMultisourceDataset(raw);
    expect(unknownStages.ok).toBe(true);
    if (!unknownStages.ok) return;
    expect(exploreRelationship(buildDailyTimeline(unknownStages.dataset), {
      exerciseName: "Squat",
      feature: "sleep_deep_minutes",
      lagDays: 2,
    }).pairs.some((pair) => pair.date === "2026-01-07")).toBe(false);
    raw.days[3].sleep!.sessions[0].stages = [{
      start: "2026-01-05T01:00:00+01:00",
      end: "2026-01-05T02:40:00+01:00",
      type: "Deep sleep",
    }, {
      start: "2026-01-05T02:40:00+01:00",
      end: "2026-01-05T02:45:00+01:00",
      type: "vendor-specific stage",
    }];
    const mixedStages = parseMultisourceDataset(raw);
    expect(mixedStages.ok).toBe(true);
    if (!mixedStages.ok) return;
    expect(exploreRelationship(buildDailyTimeline(mixedStages.dataset), {
      exerciseName: "Squat",
      feature: "sleep_deep_minutes",
      lagDays: 2,
    }).pairs.some((pair) => pair.date === "2026-01-07")).toBe(false);
  });

  it("fills omitted calendar days with unknown values instead of dropping or zero-filling them", () => {
    const raw = fixture() as { days: { date: string }[] };
    raw.days.splice(4, 1);
    const parsed = parseMultisourceDataset(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const timeline = buildDailyTimeline(parsed.dataset);
    expect(timeline).toHaveLength(12);
    expect(timeline[4]).toMatchObject({
      date: "2026-01-05",
      nutrition: null,
      weightKg: null,
      steps: { miFitness: null, phoneSeparate: null },
      workouts: [],
    });
    expect(timeline[4].rolling.energyKcal7d).not.toBeNull();
  });

  it("counts non-warmup work, keeps warmups separate, and computes Epley and singles", () => {
    const parsed = parseMultisourceDataset(fixture());
    if (!parsed.ok) throw new Error("fixture invalid");
    const analytics = buildExerciseAnalytics(buildDailyTimeline(parsed.dataset));
    const squat = analytics.find((exercise) => exercise.name === "Squat")!;
    expect(squat.workoutCount).toBe(5);
    expect(squat.workingSetCount).toBe(10);
    expect(squat.warmupSetCount).toBe(5);
    expect(squat.personalBestE1rmKg).toBeCloseTo(90 * (1 + 5 / 30));
    expect(squat.personalBestSingleKg).toBeNull();
    expect(squat.frequencyPerWeek).toBeGreaterThan(0);
  });

  it("reports the heaviest loaded working set even when reps are missing", () => {
    const raw = fixture() as {
      days: {
        workouts: {
          sets: unknown[];
        }[];
      }[];
    };
    raw.days[2].workouts[0].sets.push({
      exercise_title: "Squat",
      set_index: 3,
      set_type: "failure",
      weight_kg: 100,
      reps: null,
    });
    const parsed = parseMultisourceDataset(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const squat = buildExerciseAnalytics(buildDailyTimeline(parsed.dataset)).find((item) => item.name === "Squat")!;
    expect(squat.observations.find((observation) => observation.date === "2026-01-03")?.maxWorkingLoadKg).toBe(100);
    expect(squat.observations.find((observation) => observation.date === "2026-01-03")?.volumeKg).toBe(60 * 8 + 82 * 5);
  });

  it("keeps known zero-rep volume at zero without producing an Epley estimate", () => {
    const raw = fixture() as {
      days: {
        workouts: {
          sets: unknown[];
        }[];
      }[];
    };
    raw.days[2].workouts[0].sets.push({
      exercise_title: "Zero-rep test",
      set_index: 0,
      set_type: "normal",
      weight_kg: 80,
      reps: 0,
    });
    const parsed = parseMultisourceDataset(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const row = buildExerciseAnalytics(buildDailyTimeline(parsed.dataset))
      .find((exercise) => exercise.name === "Zero-rep test")?.observations[0];
    expect(row?.volumeKg).toBe(0);
    expect(row?.e1rmKg).toBeNull();
  });

  it("keeps extreme-but-finite source values from overflowing exercise metrics", () => {
    const raw = fixture() as {
      days: {
        workouts: {
          sets: unknown[];
        }[];
      }[];
    };
    raw.days[2].workouts[0].sets.push({
      exercise_title: "Overflow guard",
      set_index: 0,
      set_type: "normal",
      weight_kg: 1.7e308,
      reps: 10,
    });
    const parsed = parseMultisourceDataset(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const row = buildExerciseAnalytics(buildDailyTimeline(parsed.dataset))
      .find((exercise) => exercise.name === "Overflow guard")?.observations[0];
    expect(row?.maxWorkingLoadKg).toBe(1.7e308);
    expect(row?.volumeKg).toBeNull();
    expect(row?.e1rmKg).toBeNull();
  });

  it("calculates lagged correlations with missing-data counts and caveats", () => {
    const parsed = parseMultisourceDataset(fixture());
    if (!parsed.ok) throw new Error("fixture invalid");
    const timeline = buildDailyTimeline(parsed.dataset);
    const result = exploreRelationship(timeline, {
      exerciseName: "Squat",
      feature: "energy_kcal",
      lagDays: 2,
    });
    expect(result.n).toBeGreaterThan(2);
    expect(result.lagDays).toBe(2);
    expect(result.pairs.every((pair) => pair.date > "2026-01-01")).toBe(true);
    expect(result.warnings.some((warning) => warning.includes("not causation"))).toBe(true);
    expect(result.confidence95).not.toBeNull();
    expect(exploreRelationship(timeline, {
      exerciseName: "Squat",
      feature: "steps",
      lagDays: 99,
    }).lagDays).toBe(7);
    expect(exploreRelationship(timeline, {
      exerciseName: "Squat",
      feature: "steps",
      lagDays: Number.NaN,
    }).lagDays).toBe(1);
    const hugeWindow = exploreRelationship(timeline, {
      exerciseName: "Squat",
      feature: "steps",
      lagDays: 1,
      windowDays: 1e100,
    });
    expect(hugeWindow.windowDays).toBe(timeline.length);
  });

  it("explains why correlations are unavailable for a constant feature", () => {
    const raw = fixture() as {
      days: { nutrition: { energy_kcal: number | null } | null }[];
    };
    for (const day of raw.days) {
      if (day.nutrition) day.nutrition.energy_kcal = 2000;
    }
    const parsed = parseMultisourceDataset(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const result = exploreRelationship(buildDailyTimeline(parsed.dataset), {
      exerciseName: "Squat",
      feature: "energy_kcal",
      lagDays: 1,
    });
    expect(result.pearson).toBeNull();
    expect(result.warnings.some((warning) => warning.includes("no variation"))).toBe(true);
  });

  it("keeps correlations finite for very large but finite source values", () => {
    const raw = fixture() as {
      days: { nutrition: { energy_kcal: number | null } | null }[];
    };
    [1e308, 8e307, 6e307, 4e307, 2e307].forEach((value, index) => {
      raw.days[1 + index * 2].nutrition!.energy_kcal = value;
    });
    const parsed = parseMultisourceDataset(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const result = exploreRelationship(buildDailyTimeline(parsed.dataset), {
      exerciseName: "Squat",
      feature: "energy_kcal",
      lagDays: 1,
    });
    expect(result.n).toBe(5);
    expect(result.pearson === null || Number.isFinite(result.pearson)).toBe(true);
    expect(result.spearman === null || Number.isFinite(result.spearman)).toBe(true);
    expect(result.timeAdjustedPearson === null || Number.isFinite(result.timeAdjustedPearson)).toBe(true);
  });

  it("compares training and rest-day observations descriptively", () => {
    const parsed = parseMultisourceDataset(fixture());
    if (!parsed.ok) throw new Error("fixture invalid");
    const rows = compareTrainingAndRestDays(buildDailyTimeline(parsed.dataset));
    expect(rows).toHaveLength(5);
    expect(rows.find((row) => row.metric === "Steps (Mi Fitness)")?.trainingN).toBeGreaterThan(0);
  });

  it("detects repeated source records instead of silently overwriting them", () => {
    const raw = fixture() as {
      days: {
        date: string;
        workouts: { sets: unknown[]; end: string | null; duration_minutes: number | null }[];
        nutrition: { energy_kcal: number | null; protein_g: number | null; food_entries: unknown[] } | null;
      }[];
    };
    const first = raw.days[0];
    first.nutrition!.energy_kcal = null;
    const duplicateWorkout = raw.days[2].workouts[0] as {
      end: string | null;
      duration_minutes: number | null;
      sets: {
        exercise_title: string;
        set_index: number;
        set_type: string;
        weight_kg: number | null;
        reps: number | null;
      }[];
    };
    duplicateWorkout.sets[1].weight_kg = null;
    const duplicateCopy = {
      ...duplicateWorkout,
      sets: duplicateWorkout.sets.map((set) => ({ ...set })),
    };
    duplicateCopy.sets[1].weight_kg = 82;
    duplicateCopy.sets[2].reps = 7;
    duplicateCopy.end = "2026-01-03T17:05:00+01:00";
    duplicateCopy.duration_minutes = 75;
    raw.days.push({
      ...first,
      nutrition: { ...first.nutrition!, energy_kcal: 1800, protein_g: 120 },
      workouts: [{
        ...duplicateCopy,
        sets: [...duplicateCopy.sets, {
          exercise_title: "Squat",
          set_index: 3,
          set_type: "normal",
          weight_kg: 50,
          reps: 10,
        }],
      }],
    });
    const parsed = parseMultisourceDataset(raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.diagnostics.duplicateDates).toContain("2026-01-01");
      expect(parsed.diagnostics.duplicateDateFieldConflicts).toContain("2026-01-01:nutrition.protein_g");
      expect(parsed.diagnostics.duplicateWorkoutMetadataConflicts).toHaveLength(2);
      expect(parsed.diagnostics.duplicateWorkoutSetKeys).toHaveLength(3);
      expect(parsed.diagnostics.duplicateWorkoutSetConflicts).toHaveLength(1);
      const timeline = buildDailyTimeline(parsed.dataset);
      expect(timeline[0].nutrition?.energy_kcal).toBe(1800);
      const mergedWorkouts = timeline.find((day) => day.date === "2026-01-03")?.workouts;
      expect(mergedWorkouts).toHaveLength(1);
      expect(mergedWorkouts?.[0].end).toBe("2026-01-03T17:00:00+01:00");
      expect(mergedWorkouts?.[0].durationMinutes).toBe(60);
      expect(mergedWorkouts?.[0].sets).toHaveLength(4);
      expect(mergedWorkouts?.[0].sets.find((set) => set.set_index === 1)?.weight_kg).toBe(82);
      expect(mergedWorkouts?.[0].sets.find((set) => set.set_index === 2)?.reps).toBe(8);
    }
  });

  it("reports food-energy rounding differences without replacing daily totals", () => {
    const raw = fixture() as {
      days: { nutrition: { energy_kcal: number | null; food_entries: { name: string; energy_kcal: number }[] } | null }[];
    };
    raw.days[0].nutrition!.food_entries = [{ name: "rounded item", energy_kcal: 1798.4 }];
    const parsed = parseMultisourceDataset(raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.diagnostics.nutritionEnergyRoundingDays).toBe(1);
      expect(parsed.diagnostics.maxNutritionEnergyRoundingDifferenceKcal).toBeCloseTo(1.6);
      expect(parsed.dataset.days[0].nutrition?.energy_kcal).toBe(1800);
    }
  });

  it("collapses overlapping sleep intervals in favor of a classified session", () => {
    const raw = fixture() as {
      days: { sleep: { sessions: { id: string; start: string; end: string; duration_minutes: number; asleep_minutes: number; stage_minutes: Record<string, number>; stages: unknown[] }[] } | null }[];
    };
    const original = raw.days[3].sleep!.sessions[0];
    raw.days[4].sleep = {
      sessions: [{
        ...original,
        id: "overlap",
        start: "2026-01-04T23:30:00+01:00",
        end: "2026-01-05T07:30:00+01:00",
        duration_minutes: 480,
        asleep_minutes: 470,
        stage_minutes: {},
        stages: [],
      }],
    };
    const parsed = parseMultisourceDataset(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.diagnostics.overlappingSleepSessionsCollapsed).toBe(1);
    const wakeDay = buildDailyTimeline(parsed.dataset).find((day) => day.date === "2026-01-05")!;
    expect(wakeDay.sleep).toHaveLength(1);
    expect(wakeDay.sleep[0].id).toBe(original.id);
  });
});
