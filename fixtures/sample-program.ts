import type { AnalyticsExercise, AnalyticsSet, AnalyticsWorkout } from "@/lib/analytics/types";
import type { CheckInFields, ExerciseSnapshot, MealStatus, SetType } from "@/lib/types";

/**
 * Deterministic, strictly fictional 12-week training block for the public demo.
 * Every identifier starts with `sample-`, every workout is tagged
 * `source: "sample"` and nothing here is ever read from or written to a user
 * account. The anchor date is fixed so analytics examples are reproducible.
 */
export const DEMO_NOW_ISO = "2026-12-19T20:00:00.000Z";
export const DEMO_TIMEZONE = "Europe/Prague";
export const DEMO_WEEK_COUNT = 12;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const snapshots = {
  bench: {
    name: "Barbell bench press",
    equipment: "Barbell",
    metric: "load",
    convention: "total",
  },
  squat: {
    name: "Barbell back squat",
    equipment: "Barbell",
    metric: "load",
    convention: "total",
  },
  rdl: {
    name: "Romanian deadlift",
    equipment: "Barbell",
    metric: "load",
    convention: "total",
  },
  row: {
    name: "Barbell row",
    equipment: "Barbell",
    metric: "load",
    convention: "total",
  },
  press: {
    name: "Overhead press",
    equipment: "Barbell",
    metric: "load",
    convention: "total",
  },
  deadlift: {
    name: "Barbell deadlift",
    equipment: "Barbell",
    metric: "load",
    convention: "total",
  },
  incline: {
    name: "Incline dumbbell press",
    equipment: "Dumbbells",
    metric: "load",
    convention: "per_dumbbell",
  },
  pullup: {
    name: "Pull-up",
    equipment: "Pull-up bar",
    metric: "reps",
    convention: null,
  },
  plank: {
    name: "Plank",
    equipment: "Bodyweight",
    metric: "duration",
    convention: null,
  },
} satisfies Record<string, ExerciseSnapshot>;

type ExerciseKey = keyof typeof snapshots;
type RoutineKey = "lower-a" | "upper-a" | "full-body-b";

const routines: Record<
  RoutineKey,
  { title: string; dayOffset: number; startUtcMinutes: number; durationMinutes: number }
> = {
  "lower-a": { title: "Lower A", dayOffset: 0, startUtcMinutes: 16 * 60, durationMinutes: 60 },
  "upper-a": { title: "Upper A", dayOffset: 2, startUtcMinutes: 16 * 60 + 30, durationMinutes: 57 },
  "full-body-b": { title: "Full body B", dayOffset: 4, startUtcMinutes: 6 * 60 + 30, durationMinutes: 63 },
};

const weeklyOrder: RoutineKey[] = ["lower-a", "upper-a", "full-body-b"];

/** Baseline context per training week (0..10). A travel week is skipped entirely. */
const WEEK_SLEEP = [7.6, 6.4, 7.9, 6.5, 7.3, 6.3, 8.0, 6.8, 6.4, 7.6, 6.5];
const WEEK_ENERGY = [4, 3, 5, 3, 4, 2, 5, 4, 3, 4, 4];
const DAY_SLEEP_OFFSET = [0, -0.2, 0.3];
const DAY_ENERGY_OFFSET = [0, -1, 1];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number, step: number): number {
  return Math.round(value / step) * step;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

interface SessionContext {
  sleepHours: number | null;
  energy: number | null;
  sleepQuality: number | null;
  mealTimingMinutes: number | null;
  mealStatus: MealStatus | null;
  caffeineUsed: boolean | null;
  caffeineMg: number | null;
  stress: number | null;
  hydrationFeeling: number | null;
  soreness: number | null;
  notes: string | null;
  tags: string[];
  capturedAt: string;
}

function buildSessionContext(sessionNumber: number, trainedWeek: number, dayIndex: number, startMs: number): SessionContext | null {
  // One session skipped the optional check-in entirely.
  if (sessionNumber === 14) return null;
  const sleepHours =
    sessionNumber === 5 || sessionNumber === 16 || sessionNumber === 27
      ? null
      : round1(WEEK_SLEEP[trainedWeek] + DAY_SLEEP_OFFSET[dayIndex]);
  const energy =
    sessionNumber === 8 || sessionNumber === 21
      ? null
      : clamp(WEEK_ENERGY[trainedWeek] + DAY_ENERGY_OFFSET[dayIndex], 1, 5);
  const sleepQuality =
    sessionNumber % 11 === 3
      ? null
      : clamp(Math.round((sleepHours ?? 6.8) - 1 + (dayIndex === 2 ? 0.4 : 0)), 1, 5);
  const mealTimingMinutes =
    sessionNumber % 9 === 4 ? null : 70 + ((sessionNumber * 17) % 130);
  const mealStatus: MealStatus | null =
    sessionNumber === 19
      ? "prefer_not_to_say"
      : sessionNumber % 7 === 6
        ? null
        : (["light", "regular", "large"] as const)[(sessionNumber + trainedWeek) % 3];
  const caffeineUsed = sessionNumber % 13 === 6 ? null : sessionNumber % 3 !== 1;
  const caffeineMg = caffeineUsed ? 85 + ((sessionNumber * 7) % 90) : null;
  const stress = sessionNumber % 10 === 8 ? null : 1 + ((sessionNumber * 3 + trainedWeek) % 4);
  const hydrationFeeling = sessionNumber % 12 === 5 ? null : 2 + ((sessionNumber * 2) % 4);
  const soreness = sessionNumber % 8 === 7 ? null : 1 + ((trainedWeek + dayIndex) % 4);
  const notes =
    sessionNumber === 13
      ? "Back from a week off - kept everything controlled."
      : sessionNumber === 24
        ? "Busy gym; rest periods ran a little long."
        : null;

  return {
    sleepHours,
    energy,
    sleepQuality,
    mealTimingMinutes,
    mealStatus,
    caffeineUsed,
    caffeineMg,
    stress,
    hydrationFeeling,
    soreness,
    notes,
    tags: sessionNumber === 13 ? ["return"] : [],
    capturedAt: new Date(startMs - 10 * MINUTE).toISOString(),
  };
}

function readiness(sleep: number | null, energy: number | null): number {
  let score = 0;
  if (sleep !== null) {
    if (sleep >= 7.5) score += 1;
    else if (sleep < 6.6) score -= 1;
  }
  if (energy !== null) {
    if (energy >= 4) score += 1;
    else if (energy <= 2) score -= 1;
  }
  return score;
}

interface SetSpec {
  setType: SetType;
  loadKg: number | null;
  reps: number | null;
  durationSeconds: number | null;
  rpe: number | null;
  note?: string | null;
  /** Defaults to true; false leaves completedAt null (set left unfinished). */
  completed?: boolean;
}

interface ExerciseSpec {
  key: ExerciseKey;
  restSeconds: number;
  startMinute: number;
  exercises: SetSpec[];
}

function toAnalyticsSets(
  workoutId: string,
  exerciseIndex: number,
  startMs: number,
  spec: ExerciseSpec,
): AnalyticsSet[] {
  return spec.exercises.map((set, setIndex) => {
    const completedAt =
      set.completed === false
        ? null
        : new Date(startMs + (spec.startMinute + setIndex * 3) * MINUTE).toISOString();
    return {
      id: `sample-demo-${workoutId}-e${exerciseIndex}-s${setIndex}`,
      setIndex,
      setType: set.setType,
      actualLoadKg: set.loadKg,
      actualReps: set.reps,
      actualRpe: set.rpe,
      durationSeconds: set.durationSeconds,
      distanceM: null,
      completedAt,
      note: set.note ?? null,
    };
  });
}

function warmup(loadKg: number, reps: number): SetSpec {
  return { setType: "warmup", loadKg: round(loadKg, 2.5), reps, durationSeconds: null, rpe: null };
}

function working(
  loadKg: number | null,
  reps: number | null,
  rpe: number | null,
  setType: SetType = "normal",
  durationSeconds: number | null = null,
  note: string | null = null,
): SetSpec {
  return { setType, loadKg, reps, durationSeconds, rpe, note };
}

function buildExerciseSpecs(
  routine: RoutineKey,
  trainedWeek: number,
  boost: number,
  dayNoise: number,
): ExerciseSpec[] {
  const rpeBase = round1(clamp(7 + (trainedWeek % 4) * 0.5 + boost * 0.25, 6, 9.5));

  if (routine === "lower-a") {
    const squatLoad = round(90 + 3.5 * trainedWeek + 2.5 * boost, 1.25);
    const squatReps = clamp(7 - Math.floor(trainedWeek / 4) + (boost >= 1 ? 1 : 0), 4, 8);
    const squatSets: SetSpec[] = [
      warmup(squatLoad * 0.55, 5),
      ...Array.from({ length: 3 }, (_, index) =>
        working(
          squatLoad - (index === 2 && trainedWeek > 2 ? 2.5 : 0),
          index === 2 ? Math.max(4, squatReps - 1) : squatReps,
          round1(clamp(rpeBase + index * 0.25, 6, 9.5)),
        ),
      ),
    ];
    if (trainedWeek === 6 && dayNoise >= 0) {
      squatSets.push(working(squatLoad, squatReps + 1, 10, "failure", null, "Last rep was a grinder."));
    }

    const rdlLoad = round(65 + 2.5 * trainedWeek + 1.25 * boost, 1.25);
    const rdlReps = clamp(9 - (trainedWeek % 3) + (boost >= 1 ? 1 : 0), 6, 10);
    return [
      { key: "squat", restSeconds: 180, startMinute: 9, exercises: squatSets },
      {
        key: "rdl",
        restSeconds: 120,
        startMinute: 25,
        exercises: Array.from({ length: 3 }, (_, index) =>
          working(
            rdlLoad,
            clamp(rdlReps - index, 5, 10),
            round1(clamp(rpeBase + 0.5, 6, 9.5)),
          ),
        ),
      },
      {
        key: "plank",
        restSeconds: 60,
        startMinute: 38,
        exercises: Array.from({ length: 3 }, () =>
          working(null, null, null, "normal", 45 + 3 * trainedWeek + (boost > 0 ? 5 : 0)),
        ),
      },
    ];
  }

  if (routine === "upper-a") {
    const benchLoad = round(72.5 + 2.5 * trainedWeek + 2.5 * boost, 1.25);
    const benchReps = clamp(
      8 - Math.round(trainedWeek / 3) + (boost >= 1 ? 1 : boost <= -1 ? -1 : 0),
      4,
      10,
    );
    const benchSets: SetSpec[] = [
      warmup(benchLoad * 0.6, 5),
      ...Array.from({ length: 3 }, (_, index) =>
        working(
          benchLoad - (index === 2 && trainedWeek > 4 ? 2.5 : 0),
          index === 2 ? Math.max(3, benchReps - 1) : benchReps,
          round1(clamp(rpeBase + index * 0.25, 6, 9.5)),
        ),
      ),
    ];
    if (trainedWeek === 10) {
      benchSets.push(
        working(
          round(benchLoad * 0.75, 1.25),
          10,
          9.5,
          "drop",
          null,
          "Short back-off drop set.",
        ),
      );
    }

    const rowLoad = round(55 + 2.5 * trainedWeek + 2.5 * boost, 1.25);
    const pressLoad = round(35 + 2.5 * Math.floor(trainedWeek / 2) + 1.25 * boost, 1.25);
    const pressReps = clamp(7 - Math.floor(trainedWeek / 4) + (boost >= 1 ? 1 : 0), 4, 8);
    return [
      { key: "bench", restSeconds: 150, startMinute: 8, exercises: benchSets },
      {
        key: "row",
        restSeconds: 120,
        startMinute: 23,
        exercises: [
          ...Array.from({ length: 3 }, (_, index) =>
            working(
              rowLoad,
              clamp(9 - (trainedWeek % 3) + (index === 0 && boost >= 1 ? 1 : 0), 6, 10),
              round1(clamp(rpeBase + 0.5, 6, 9.5)),
            ),
          ),
          ...(trainedWeek === 7
            ? [
                {
                  setType: "normal" as SetType,
                  loadKg: null,
                  reps: null,
                  durationSeconds: null,
                  rpe: null,
                  note: "Stopped after the first three sets.",
                  completed: false,
                },
              ]
            : []),
        ],
      },
      { key: "press", restSeconds: 120, startMinute: 35, exercises: [
        ...Array.from({ length: 3 }, (_, index) =>
          working(
            pressLoad,
            clamp(pressReps - (index === 2 ? 1 : 0), 4, 9),
            round1(clamp(rpeBase + index * 0.25, 6, 9.5)),
          ),
        ),
      ] },
    ];
  }

  const deadliftLoad = round(110 + 4 * trainedWeek + 2.5 * boost, 2.5);
  const inclineLoad = round(22 + 2 * Math.floor(trainedWeek / 2) + 2 * boost, 2);
  const benchLoad = round(65 + 2.5 * trainedWeek + 1.25 * boost, 1.25);
  const benchReps = clamp(9 - Math.round(trainedWeek / 3) + (boost >= 1 ? 1 : 0), 5, 11);
  return [
    {
      key: "bench",
      restSeconds: 150,
      startMinute: 7,
      exercises: [
        warmup(benchLoad * 0.6, 5),
        ...Array.from({ length: 3 }, (_, index) =>
          working(
            benchLoad - (index === 2 && trainedWeek > 5 ? 2.5 : 0),
            clamp(benchReps - (index === 2 ? 1 : 0), 4, 11),
            round1(clamp(rpeBase + index * 0.25, 6, 9.5)),
          ),
        ),
      ],
    },
    {
      key: "deadlift",
      restSeconds: 180,
      startMinute: 21,
      exercises: [
        warmup(deadliftLoad * 0.6, 5),
        ...Array.from({ length: 3 }, (_, index) =>
          working(
            deadliftLoad - (index === 2 ? 5 : 0),
            clamp(5 + (boost >= 1 ? 1 : 0) - (index === 2 ? 1 : 0), 3, 7),
            round1(clamp(rpeBase + index * 0.5, 6, 9.5)),
          ),
        ),
      ],
    },
    {
      key: "incline",
      restSeconds: 90,
      startMinute: 37,
      exercises: Array.from({ length: 3 }, (_, index) =>
        working(
          inclineLoad,
          clamp(9 - Math.floor(trainedWeek / 4) - index + (boost >= 1 ? 1 : 0), 5, 11),
          round1(clamp(rpeBase + index * 0.25, 6, 9.5)),
        ),
      ),
    },
    {
      key: "pullup",
      restSeconds: 90,
      startMinute: 49,
      exercises: Array.from({ length: 3 }, (_, index) =>
        working(
          null,
          clamp(6 + Math.floor(trainedWeek / 2) + (boost >= 1 ? 1 : 0) - index * 2, 3, 14),
          round1(clamp(rpeBase + index * 0.25, 6, 9.5)),
        ),
      ),
    },
  ];
}

/** Builds the complete fictional demo block (33 completed workouts across 11 active weeks). */
export function buildDemoProgramWorkouts(): AnalyticsWorkout[] {
  const now = new Date(DEMO_NOW_ISO);
  // Monday of the anchor week, then walk back 11 weeks so the final week includes "today".
  const anchorDay = now.getUTCDay();
  const anchorMondayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - ((anchorDay + 6) % 7) * DAY;
  const earliestMondayMs = anchorMondayMs - (DEMO_WEEK_COUNT - 1) * 7 * DAY;

  const completed: AnalyticsWorkout[] = [];
  let trainedWeek = 0;
  let sessionNumber = 0;

  for (let calendarWeek = 0; calendarWeek < DEMO_WEEK_COUNT; calendarWeek += 1) {
    const weekStartMs = earliestMondayMs + calendarWeek * 7 * DAY;
    // Week 7 is a travel week with no sessions, creating a realistic gap.
    if (calendarWeek === 6) continue;

    for (let dayIndex = 0; dayIndex < weeklyOrder.length; dayIndex += 1) {
      const routineKey = weeklyOrder[dayIndex];
      const routine = routines[routineKey];
      const startMs = weekStartMs + routine.dayOffset * DAY + routine.startUtcMinutes * MINUTE;
      const durationMinutes = routine.durationMinutes + ((trainedWeek * 3 + dayIndex * 2) % 6);
      const endMs = startMs + durationMinutes * MINUTE;

      const context = buildSessionContext(sessionNumber, trainedWeek, dayIndex, startMs);
      const effectiveSleep =
        sessionNumber === 16 ? round1(WEEK_SLEEP[trainedWeek] + DAY_SLEEP_OFFSET[dayIndex]) : (context?.sleepHours ?? null);
      const effectiveEnergy =
        sessionNumber === 21
          ? clamp(WEEK_ENERGY[trainedWeek] + DAY_ENERGY_OFFSET[dayIndex], 1, 5)
          : (context?.energy ?? WEEK_ENERGY[trainedWeek]);
      const boost = readiness(effectiveSleep, effectiveEnergy);
      const dayNoise = ((trainedWeek * 2 + dayIndex * 3) % 5) - 2;

      const workoutId = `sample-demo-w${String(calendarWeek).padStart(2, "0")}-d${dayIndex}`;
      const specs = buildExerciseSpecs(routineKey, trainedWeek, boost, dayNoise);
      const exercises: AnalyticsExercise[] = specs.map((spec, exerciseIndex) => ({
        id: `sample-demo-${workoutId}-e${exerciseIndex}`,
        exerciseId: spec.key,
        loggedPosition: exerciseIndex,
        snapshot: snapshots[spec.key],
        restSeconds: spec.restSeconds,
        notes: null,
        sets: toAnalyticsSets(workoutId, exerciseIndex, startMs, spec),
      }));

      const checkInContext: CheckInFields | null = context
        ? {
            sleepHours: context.sleepHours,
            sleepQuality: context.sleepQuality,
            energy: context.energy,
            mealTimingMinutes: context.mealTimingMinutes,
            mealStatus: context.mealStatus,
            caffeineUsed: context.caffeineUsed,
            caffeineMg: context.caffeineMg,
            stress: context.stress,
            hydrationFeeling: context.hydrationFeeling,
            soreness: context.soreness,
            notes: context.notes,
            tags: context.tags,
          }
        : null;

      completed.push({
        id: workoutId,
        title: routine.title,
        status: "completed",
        sourceRoutineId: `sample-demo-routine-${routineKey}`,
        planSnapshot: null,
        startAt: new Date(startMs).toISOString(),
        endAt: new Date(endMs).toISOString(),
        timezone: DEMO_TIMEZONE,
        context: checkInContext,
        exercises,
        source: "sample",
      });

      sessionNumber += 1;
    }
    trainedWeek += 1;
  }

  return completed;
}
