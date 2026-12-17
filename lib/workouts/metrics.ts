import type { ExerciseMetric, LoadConvention } from "../types";

export const metricLabels: Record<ExerciseMetric, string> = {
  load: "Weight + reps",
  reps: "Bodyweight reps",
  weighted_bodyweight: "Weighted bodyweight",
  assisted_bodyweight: "Assisted bodyweight",
  duration: "Duration",
  distance_duration: "Distance + duration",
  distance_load: "Distance + load",
};

export const conventionLabels: Record<LoadConvention, string> = {
  total: "Total load",
  per_side: "Per side",
  per_dumbbell: "Per dumbbell",
};

export const setTypeLabels = {
  warmup: "Warm-up",
  normal: "Working",
  drop: "Drop",
  failure: "Failure",
} as const;

export type LoadInputKind = "none" | "load" | "added" | "assist";

export interface MetricInputShape {
  loadKind: LoadInputKind;
  showReps: boolean;
  showDuration: boolean;
  showDistance: boolean;
}

export const metricInputShapes: Record<ExerciseMetric, MetricInputShape> = {
  load: { loadKind: "load", showReps: true, showDuration: false, showDistance: false },
  reps: { loadKind: "none", showReps: true, showDuration: false, showDistance: false },
  weighted_bodyweight: { loadKind: "added", showReps: true, showDuration: false, showDistance: false },
  assisted_bodyweight: { loadKind: "assist", showReps: true, showDuration: false, showDistance: false },
  duration: { loadKind: "none", showReps: false, showDuration: true, showDistance: false },
  distance_duration: { loadKind: "none", showReps: false, showDuration: true, showDistance: true },
  distance_load: { loadKind: "load", showReps: false, showDuration: false, showDistance: true },
};

export function loadInputLabel(kind: LoadInputKind, units: string): string {
  switch (kind) {
    case "added":
      return `Added load (${units})`;
    case "assist":
      return `Assistance (${units})`;
    case "load":
      return `Load (${units})`;
    default:
      return "Load";
  }
}
