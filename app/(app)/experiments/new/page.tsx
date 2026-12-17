import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, FlaskConical, RotateCcw } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { ExperimentForm } from "@/components/experiment-form";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { getOutcome } from "@/lib/analytics/context";
import { loadAnalyticsWorkouts } from "@/lib/analytics/repository";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import {
  buildExperimentFormOptions,
  defaultExperimentInitial,
} from "@/lib/experiments/form-options";
import { getExperimentDetailView, repeatTitle } from "@/lib/experiments/service";
import { conventionLabels, metricLabels } from "@/lib/workouts/metrics";

export const metadata: Metadata = { title: "New experiment" };
export const dynamic = "force-dynamic";

export default async function NewExperimentPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  const user = await requireUser();
  const query = await searchParams;
  const db = getDb();
  const workouts = await loadAnalyticsWorkouts(db, user.id);
  const options = buildExperimentFormOptions(workouts);

  let sourceTitle: string | null = null;
  let initial = defaultExperimentInitial(options);
  const fromId = typeof query.from === "string" ? query.from.trim() : "";
  if (fromId) {
    const source = await getExperimentDetailView(db, user.id, fromId);
    if (!source) notFound();
    sourceTitle = source.title;
    initial = {
      title: repeatTitle(source.title),
      question: source.question ?? "",
      factor: source.currentCriteria.factor,
      exerciseKey: source.currentCriteria.exerciseKey,
      outcome: source.currentCriteria.outcome,
      filters: source.currentCriteria.filters,
      targetN: source.currentCriteria.targetN,
      dateRangeStart: source.currentCriteria.dateRangeStart,
      dateRangeEnd: source.currentCriteria.dateRangeEnd,
    };
    // Repeating an experiment may target an exercise snapshot that is no longer
    // present in current completed workouts; keep it selectable only when present.
    if (!options.exerciseOptions.some((option) => option.key === initial.exerciseKey)) {
      options.exerciseOptions = [
        {
          key: source.currentCriteria.exerciseKey,
          label: `${source.currentCriteria.exerciseName} · ${metricLabels[source.currentCriteria.metric] ?? source.currentCriteria.metric}${source.currentCriteria.convention ? ` · ${conventionLabels[source.currentCriteria.convention] ?? source.currentCriteria.convention}` : ""} · snapshot unavailable in current logs`,
          metric: metricLabels[source.currentCriteria.metric] ?? source.currentCriteria.metric,
          workoutCount: 0,
        },
        ...options.exerciseOptions,
      ];
      const savedOutcome = getOutcome(source.currentCriteria.outcome);
      options.outcomesByExercise[source.currentCriteria.exerciseKey] =
        options.outcomesByExercise[source.currentCriteria.exerciseKey] ??
        [
          {
            id: source.currentCriteria.outcome,
            label: savedOutcome?.label ?? source.currentCriteria.outcome,
            description: "Stored outcome snapshot. Current logs no longer contain this exercise snapshot.",
            unit: savedOutcome?.unit ?? "kg",
          },
        ];
    }
    if (
      source.currentCriteria.filters.routine !== "all" &&
      !options.routineOptions.some((option) => option.value === source.currentCriteria.filters.routine)
    ) {
      options.routineOptions = [
        ...options.routineOptions,
        {
          value: source.currentCriteria.filters.routine,
          label: source.currentCriteria.routineLabel ?? "Saved routine",
        },
      ];
    }
  }

  return (
    <div className="animate-fade-rise">
      <PageHeader
        eyebrow="Experiments"
        title={sourceTitle ? "Repeat experiment" : "New experiment"}
        description={
          sourceTitle
            ? `Starting a separate experiment from “${sourceTitle}”. Adjust criteria if needed; the new experiment registers as version 1 with its own observation membership.`
            : "Define a question and register criteria before reviewing observations. RepLab keeps every version of the criteria and lists why each completed workout is included or excluded."
        }
        actions={
          <Link href="/experiments" className={buttonVariants({ variant: "ghost", size: "sm" })}>
            Back to experiments
          </Link>
        }
      />

      {sourceTitle ? (
        <p
          role="status"
          className="mb-5 flex items-start gap-2 rounded-lg border border-accent/35 bg-accent-soft px-3.5 py-3 text-sm text-accent"
        >
          <RotateCcw aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            Repeating “{sourceTitle}” prefills the criteria below. Saving creates a new experiment, not
            a new version of the original.
          </span>
        </p>
      ) : null}

      {options.exerciseOptions.length === 0 ? (
        <EmptyState
          icon={<FlaskConical aria-hidden="true" className="size-5" />}
          title="Finish a workout first"
          description="Experiments compare observations from your own completed workouts. Finish at least one session with the exercise you want to track, then create your experiment."
          action={
            <Link href="/train" className={buttonVariants({ variant: "primary" })}>
              Go to train <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          }
        />
      ) : (
        <ExperimentForm
          initial={initial}
          factors={options.factors}
          exerciseOptions={options.exerciseOptions}
          outcomesByExercise={options.outcomesByExercise}
          routineOptions={options.routineOptions}
          cancelHref="/experiments"
          submitLabel="Create experiment"
        />
      )}
    </div>
  );
}
