import type {
  ExperimentExerciseOption,
  ExperimentFactorOption,
  ExperimentFormInitial,
  ExperimentOutcomeOption,
  ExperimentRoutineOption,
} from "@/components/experiment-form";
import {
  contextFactors,
  defaultOutcomeByMetric,
  listRoutineFilterOptions,
  outcomesForMetric,
} from "@/lib/analytics/context";
import { listExerciseRefs } from "@/lib/analytics/engine";
import type { AnalyticsWorkout } from "@/lib/analytics/types";
import { conventionLabels, metricLabels } from "@/lib/workouts/metrics";

export interface ExperimentFormOptions {
  factors: ExperimentFactorOption[];
  exerciseOptions: ExperimentExerciseOption[];
  outcomesByExercise: Record<string, ExperimentOutcomeOption[]>;
  routineOptions: ExperimentRoutineOption[];
  defaultExerciseKey: string;
  defaultOutcome: string;
}

export function buildExperimentFormOptions(workouts: AnalyticsWorkout[]): ExperimentFormOptions {
  const refs = listExerciseRefs(workouts);
  const factors: ExperimentFactorOption[] = contextFactors.map((factor) => ({
    id: factor.id,
    label: factor.label,
    description: factor.description,
    groups: [factor.groups[0], factor.groups[1]],
  }));

  const exerciseOptions: ExperimentExerciseOption[] = [];
  const outcomesByExercise: Record<string, ExperimentOutcomeOption[]> = {};
  for (const ref of refs) {
    const convention = ref.snapshot.convention
      ? conventionLabels[ref.snapshot.convention]
      : "convention unknown";
    exerciseOptions.push({
      key: ref.key,
      label: `${ref.name} · ${metricLabels[ref.snapshot.metric]} · ${convention}`,
      metric: metricLabels[ref.snapshot.metric],
      workoutCount: ref.workoutCount,
    });
    outcomesByExercise[ref.key] = outcomesForMetric(ref.snapshot.metric).map((outcome) => ({
      id: outcome.id,
      label: outcome.label,
      description: outcome.description,
      unit: outcome.unit,
    }));
  }

  const firstRef = refs[0] ?? null;
  const defaultExerciseKey = firstRef?.key ?? "";
  const defaultOutcome = firstRef
    ? defaultOutcomeByMetric[firstRef.snapshot.metric] ?? outcomesByExercise[firstRef.key]?.[0]?.id ?? "e1rm"
    : "e1rm";

  return {
    factors,
    exerciseOptions,
    outcomesByExercise,
    routineOptions: listRoutineFilterOptions(workouts),
    defaultExerciseKey,
    defaultOutcome,
  };
}

export function defaultExperimentInitial(options: ExperimentFormOptions): ExperimentFormInitial {
  return {
    title: "",
    question: "",
    factor: "sleep_hours",
    exerciseKey: options.defaultExerciseKey,
    outcome: options.defaultOutcome,
    filters: {
      routine: "all",
      position: "all",
      repMin: null,
      repMax: null,
      rpeMin: null,
      rpeMax: null,
    },
    targetN: null,
    dateRangeStart: null,
    dateRangeEnd: null,
  };
}
