import type { ExerciseMetric } from "../types";
// Reuse the original pure domain helpers instead of forking their number rules.
import { optionalNumber, validSet } from "./workout.js";

export interface SetResultValues {
  actualLoadKg: number | null;
  actualReps: number | null;
  actualRpe: number | null;
  durationSeconds: number | null;
  distanceM: number | null;
}

/**
 * Returns why a set cannot be marked complete for the exercise's metric type,
 * or null when the recorded result is valid. Draft (incomplete) sets are not
 * passed through this check.
 */
export function getSetCompletionIssue(metric: ExerciseMetric, values: SetResultValues): string | null {
  if (values.actualRpe !== null) {
    const rpe = optionalNumber(values.actualRpe, { max: 10 });
    if (rpe === null || rpe < 1) return "RPE must be between 1 and 10.";
  }

  const load = optionalNumber(values.actualLoadKg ?? "", { max: 2000 });
  const duration = optionalNumber(values.durationSeconds ?? "", { integer: true, max: 86400 });
  const distance = optionalNumber(values.distanceM ?? "", { max: 1_000_000 });

  switch (metric) {
    case "load":
      if (!validSet({ load: values.actualLoadKg ?? "", reps: values.actualReps ?? "" }, "load")) {
        return "Enter load and reps to complete this set.";
      }
      return null;
    case "reps":
      if (!validSet({ reps: values.actualReps ?? "" }, "reps")) {
        return "Enter reps to complete this set.";
      }
      return null;
    case "weighted_bodyweight":
      if (!validSet({ load: values.actualLoadKg ?? "", reps: values.actualReps ?? "" }, "load")) {
        return "Enter added load and reps to complete this set.";
      }
      return null;
    case "assisted_bodyweight":
      if (!validSet({ load: values.actualLoadKg ?? "", reps: values.actualReps ?? "" }, "load")) {
        return "Enter assistance load and reps to complete this set.";
      }
      return null;
    case "duration":
      if (duration === null || duration <= 0) {
        return "Enter a duration to complete this set.";
      }
      return null;
    case "distance_duration":
      if (distance === null || distance <= 0 || duration === null || duration <= 0) {
        return "Enter distance and duration to complete this set.";
      }
      return null;
    case "distance_load":
      if (distance === null || distance <= 0 || load === null) {
        return "Enter distance and load to complete this set.";
      }
      return null;
    default:
      // Unknown metrics are never silently accepted as valid completed results.
      return "This exercise type cannot be completed yet.";
  }
}
