import { validSet } from "../workouts/workout.js";

export function estimateOneRepMax(set, exercise) {
  if (!set.completedAt || set.type !== "normal" || exercise.metric !== "load"
      || exercise.convention !== "total" || !validSet(set, exercise.metric)) return null;

  const weight = Number(set.load);
  const reps = Number(set.reps);
  if (reps > 10 || weight === 0) return null;
  return reps === 1 ? weight : weight * (1 + reps / 30);
}

export function exerciseObservations(workouts, exerciseId) {
  return workouts.flatMap((workout) => {
    if (!workout.endAt) return [];
    const estimates = workout.exercises
      .filter((exercise) => exercise.exerciseId === exerciseId)
      .flatMap((exercise) => exercise.sets.map((set) => estimateOneRepMax(set, exercise.snapshot)))
      .filter((estimate) => estimate !== null);

    return estimates.length === 0 ? [] : [{
      id: workout.id, title: workout.title, date: workout.startAt, timezone: workout.timezone,
      value: Math.max(...estimates), context: workout.context,
    }];
  }).sort((a, b) => a.date.localeCompare(b.date));
}

export function quantile(values, fraction) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = (sorted.length - 1) * fraction;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (index - lower);
}

export function compareGroups(observations, classify) {
  const groups = [[], []];
  let missing = 0;
  for (const observation of observations) {
    const group = classify(observation.context);
    if (group === 0 || group === 1) groups[group].push(observation.value);
    else missing++;
  }

  const summaries = groups.map((values) => ({
    n: values.length,
    median: quantile(values, 0.5),
    iqr: values.length >= 4 ? [quantile(values, 0.25), quantile(values, 0.75)] : null,
  }));
  const minimum = Math.min(...summaries.map((group) => group.n));

  return {
    groups: summaries,
    missing,
    difference: minimum >= 3 ? summaries[0].median - summaries[1].median : null,
    status: minimum < 3 ? "Insufficient observations" : minimum < 8 ? "Exploratory comparison" : "Descriptive comparison",
  };
}
