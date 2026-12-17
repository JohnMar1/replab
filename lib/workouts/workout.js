import { catalog } from "../exercises/catalog.js";

export function emptySet(id, target = null) {
  return { id, target, load: "", reps: "", type: "normal", completedAt: null };
}

export function workoutExercise(exerciseId, id, count = 1, target = null) {
  return {
    id: id(),
    exerciseId,
    snapshot: { ...catalog[exerciseId] },
    sets: Array.from({ length: count }, () => emptySet(id(), target)),
  };
}

export function startWorkout({ routine, id, now, timezone }) {
  return {
    id: id(),
    title: routine?.title ?? "Open session",
    startAt: now,
    endAt: null,
    timezone,
    context: null,
    exercises: routine?.exercises.map((exercise) => workoutExercise(
      exercise.exerciseId, id, exercise.sets, { min: exercise.minReps, max: exercise.maxReps },
    )) ?? [],
  };
}

export function optionalNumber(raw, { max = Infinity, integer = false } = {}) {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  if (typeof raw === "string" && raw.trim() === "") return null;
  const number = Number(raw);
  if (!Number.isFinite(number) || number < 0 || number > max) return null;
  if (integer && !Number.isInteger(number)) return null;
  return number;
}

export function validSet(set, metric) {
  const reps = optionalNumber(set.reps, { integer: true, max: 999 });
  return reps !== null && reps > 0
    && (metric === "reps" || (metric === "load" && optionalNumber(set.load, { max: 2000 }) !== null));
}
