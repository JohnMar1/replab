import { catalog } from "../lib/exercises/catalog.js";

const examples = [
  [82.5, 6, 6.5, 2, false], [82.5, 7, 7.5, 4, true],
  [85, 6, 7.2, 4, false], [85, 5, 6, 2, true],
  [85, 7, 8, 5, true], [87.5, 5, null, 3, null],
  [87.5, 6, 7, 4, false], [85, 6, 6.5, 3, false],
  [90, 6, 8, 5, true], [90, 5, 6.2, 3, false],
  [92.5, 6, 7.5, 4, true], [92.5, 7, 8, 5, true],
];

export const syntheticWorkouts = examples.map(([load, reps, sleepHours, energy, caffeineUsed], index) => {
  const start = Date.UTC(2026, 10, 4 + index * 3, 17);
  const startAt = new Date(start).toISOString();
  const endAt = new Date(start + 48 * 60_000).toISOString();
  return {
    id: "sample-" + index,
    title: "Upper body",
    startAt,
    endAt,
    timezone: "Europe/Prague",
    context: { sleepHours, energy, caffeineUsed, mealTimingMinutes: null, capturedAt: startAt },
    exercises: [{
      id: "sample-bench-" + index,
      exerciseId: "bench",
      snapshot: { ...catalog.bench },
      sets: [{ id: "sample-set-" + index, type: "normal", load, reps, completedAt: endAt }],
    }],
  };
});
