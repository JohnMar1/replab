import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Info } from "lucide-react";
import { ExperimentForm } from "@/components/experiment-form";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { getOutcome } from "@/lib/analytics/context";
import { loadAnalyticsWorkouts } from "@/lib/analytics/repository";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { buildExperimentFormOptions } from "@/lib/experiments/form-options";
import { getExperimentDetailView } from "@/lib/experiments/service";
import { conventionLabels, metricLabels } from "@/lib/workouts/metrics";

export const metadata: Metadata = { title: "Edit experiment" };
export const dynamic = "force-dynamic";

export default async function EditExperimentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const db = getDb();
  const detail = await getExperimentDetailView(db, user.id, id);
  if (!detail) notFound();
  if (detail.status === "archived") redirect(`/experiments/${detail.id}`);

  const workouts = await loadAnalyticsWorkouts(db, user.id);
  const options = buildExperimentFormOptions(workouts);
  const criteria = detail.currentCriteria;

  if (!options.exerciseOptions.some((option) => option.key === criteria.exerciseKey)) {
    options.exerciseOptions = [
      {
        key: criteria.exerciseKey,
        label: `${criteria.exerciseName} · ${metricLabels[criteria.metric] ?? criteria.metric}${criteria.convention ? ` · ${conventionLabels[criteria.convention] ?? criteria.convention}` : ""} · snapshot unavailable in current logs`,
        metric: metricLabels[criteria.metric] ?? criteria.metric,
        workoutCount: 0,
      },
      ...options.exerciseOptions,
    ];
    const savedOutcome = getOutcome(criteria.outcome);
    options.outcomesByExercise[criteria.exerciseKey] = options.outcomesByExercise[criteria.exerciseKey] ?? [
      {
        id: criteria.outcome,
        label: savedOutcome?.label ?? criteria.outcome,
        description: "Stored outcome snapshot; current logs no longer contain this exercise.",
        unit: savedOutcome?.unit ?? "kg",
      },
    ];
  }

  if (
    criteria.filters.routine !== "all" &&
    !options.routineOptions.some((option) => option.value === criteria.filters.routine)
  ) {
    options.routineOptions = [
      ...options.routineOptions,
      {
        value: criteria.filters.routine,
        label: criteria.routineLabel ?? "Saved routine",
      },
    ];
  }

  return (
    <div className="animate-fade-rise">
      <PageHeader
        eyebrow="Experiments"
        title="Edit experiment"
        description={`Current criteria are version ${detail.registrationVersion}. Changing the exercise, factor, outcome, filters, target or dates creates version ${detail.registrationVersion + 1} and recomputes membership for that version; earlier versions stay in the history.`}
        actions={
          <Link
            href={`/experiments/${detail.id}`}
            className={buttonVariants({ variant: "ghost", size: "sm" })}
          >
            Back to experiment
          </Link>
        }
      />

      <div className="mb-5 flex items-start gap-2.5 rounded-lg border border-line bg-surface px-3.5 py-3 text-xs leading-relaxed text-muted">
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent" />
        <p>
          Metadata-only edits to the title or question do not create a new criteria version. Archived
          experiments cannot be edited; restore or repeat them instead.
        </p>
      </div>

      <ExperimentForm
        initial={{
          id: detail.id,
          title: detail.title,
          question: detail.question ?? "",
          factor: criteria.factor,
          exerciseKey: criteria.exerciseKey,
          outcome: criteria.outcome,
          filters: criteria.filters,
          targetN: criteria.targetN,
          dateRangeStart: criteria.dateRangeStart,
          dateRangeEnd: criteria.dateRangeEnd,
        }}
        factors={options.factors}
        exerciseOptions={options.exerciseOptions}
        outcomesByExercise={options.outcomesByExercise}
        routineOptions={options.routineOptions}
        cancelHref={`/experiments/${detail.id}`}
        submitLabel="Save changes"
      />
    </div>
  );
}
