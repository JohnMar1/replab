import type { Metadata } from "next";
import Link from "next/link";
import {
  Archive,
  ArrowRight,
  CheckCircle2,
  CircleDot,
  FlaskConical,
  Plus,
  RotateCcw,
  Target,
} from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { contextFactors } from "@/lib/analytics/context";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { listExperimentSummaries } from "@/lib/experiments/service";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Experiments" };
export const dynamic = "force-dynamic";

function statusTone(status: string): string {
  if (status === "Descriptive comparison") return "border-accent/40 bg-accent-soft text-accent";
  if (status === "Exploratory comparison") return "border-warn/40 bg-warn/10 text-warn";
  return "border-line bg-surface-2 text-muted";
}

function timingTone(kind: string): string {
  if (kind === "prospective") return "border-accent/40 bg-accent-soft text-accent";
  if (kind === "retrospective") return "border-line bg-surface-2 text-muted";
  return "border-warn/35 bg-warn/10 text-warn";
}

export default async function ExperimentsPage() {
  const user = await requireUser();
  const list = await listExperimentSummaries(getDb(), user.id);
  const active = list.experiments.filter((experiment) => experiment.status === "active");
  const archived = list.experiments.filter((experiment) => experiment.status === "archived");

  return (
    <div className="animate-fade-rise">
      <PageHeader
        eyebrow="Experiments"
        title="Personal experiments"
        description="Define a question, register versioned criteria and review naturally occurring observations. Results are descriptive associations in your own logs — never causal proof."
        actions={
          list.experiments.length > 0 ? (
            <Link href="/experiments/new" className={buttonVariants({ variant: "primary", size: "sm" })}>
              <Plus aria-hidden="true" className="size-4" />
              New experiment
            </Link>
          ) : null
        }
      />

      {list.experiments.length === 0 ? (
        <EmptyState
          icon={<FlaskConical aria-hidden="true" className="size-5" />}
          title={list.availableExerciseCount === 0 ? "Finish a workout first" : "No experiments yet"}
          description={
            list.availableExerciseCount === 0
              ? "Experiments compare your own completed sessions. Finish at least one workout, add optional check-in context, then define your question here."
              : "Pick an exercise from your completed workouts, choose a context factor and outcome, and RepLab will track included and excluded observations against versioned criteria."
          }
          action={
            list.availableExerciseCount === 0 ? (
              <Link href="/train" className={buttonVariants({ variant: "primary" })}>
                Go to train <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            ) : (
              <Link href="/experiments/new" className={buttonVariants({ variant: "primary" })}>
                <Plus aria-hidden="true" className="size-4" />
                Create experiment
              </Link>
            )
          }
        />
      ) : (
        <>
          <section aria-labelledby="active-experiments-heading">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 id="active-experiments-heading" className="text-lg font-bold tracking-tight">
                Active experiments
              </h2>
              <span className="font-mono text-xs text-muted">{active.length}</span>
            </div>
            {active.length === 0 ? (
              <p className="surface-card p-5 text-sm text-muted">
                No active experiments. Restore an archived experiment or repeat one with new criteria.
              </p>
            ) : (
              <div className="grid gap-4 lg:grid-cols-2">
                {active.map((experiment) => (
                  <ExperimentCard
                    key={experiment.id}
                    experiment={experiment}
                    timezone={user.timezone}
                  />
                ))}
              </div>
            )}
          </section>

          {archived.length > 0 ? (
            <section aria-labelledby="archived-experiments-heading" className="mt-10">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 id="archived-experiments-heading" className="text-lg font-bold tracking-tight">
                  Archived experiments
                </h2>
                <span className="font-mono text-xs text-muted">{archived.length}</span>
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                {archived.map((experiment) => (
                  <ExperimentCard
                    key={experiment.id}
                    experiment={experiment}
                    timezone={user.timezone}
                  />
                ))}
              </div>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

function ExperimentCard({
  experiment,
  timezone,
}: {
  experiment: Awaited<ReturnType<typeof listExperimentSummaries>>["experiments"][number];
  timezone: string;
}) {
  const factor = contextFactors.find((item) => item.id === experiment.factor);
  const isArchived = experiment.status === "archived";
  const progressPercent =
    experiment.targetN && experiment.targetN > 0
      ? Math.min(100, Math.round((experiment.includedCount / experiment.targetN) * 100))
      : null;

  return (
    <article className="surface-card flex flex-col p-4 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/experiments/${experiment.id}`}
              className="text-base font-bold tracking-tight underline-offset-4 hover:text-accent hover:underline"
            >
              {experiment.title}
            </Link>
            <span
              className={
                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.66rem] font-semibold " +
                (isArchived
                  ? "border-line bg-surface-2 text-muted"
                  : "border-accent/35 bg-accent-soft text-accent")
              }
            >
              {isArchived ? (
                <Archive aria-hidden="true" className="size-3" />
              ) : (
                <CircleDot aria-hidden="true" className="size-3" />
              )}
              {isArchived ? "Archived" : "Active"}
            </span>
            <span
              className={
                "inline-flex items-center rounded-full border px-2 py-0.5 text-[0.66rem] font-semibold " +
                timingTone(experiment.timing.kind)
              }
            >
              {experiment.timing.label}
            </span>
          </div>
          {experiment.question ? (
            <p className="mt-1.5 text-sm leading-relaxed text-muted">{experiment.question}</p>
          ) : null}
        </div>
        <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.66rem] font-semibold text-muted">
          v{experiment.registrationVersion}
        </span>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg border border-line bg-bg px-3 py-2">
          <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">Exercise</dt>
          <dd className="mt-0.5 font-semibold">{experiment.exerciseName}</dd>
        </div>
        <div className="rounded-lg border border-line bg-bg px-3 py-2">
          <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">Outcome</dt>
          <dd className="mt-0.5 font-semibold">{experiment.outcome}</dd>
        </div>
        <div className="rounded-lg border border-line bg-bg px-3 py-2">
          <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">Factor</dt>
          <dd className="mt-0.5 font-semibold">{factor?.label ?? experiment.factor}</dd>
          <dd className="mt-0.5 text-[0.68rem] text-muted">
            “{experiment.categories[0]}” vs “{experiment.categories[1]}”
          </dd>
        </div>
        <div className="rounded-lg border border-line bg-bg px-3 py-2">
          <dt className="flex items-center gap-1 text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
            <Target aria-hidden="true" className="size-3" />
            Observations
          </dt>
          <dd className="mt-0.5 font-mono text-sm font-bold">{experiment.includedCount}</dd>
          <dd className="mt-0.5 text-[0.68rem] text-muted">
            {experiment.targetN ? `Target ${experiment.targetN}` : "No target set"} ·{" "}
            {experiment.excludedCount} excluded
          </dd>
        </div>
      </dl>

      {progressPercent !== null ? (
        <div className="mt-3" aria-hidden="true">
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full rounded-full bg-accent" style={{ width: `${progressPercent}%` }} />
          </div>
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span
          className={
            "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold " +
            statusTone(experiment.resultStatus)
          }
        >
          <CheckCircle2 aria-hidden="true" className="size-3.5" />
          {experiment.resultStatus}
        </span>
        <span className="font-mono text-[0.68rem] text-muted">
          n = {experiment.groupCounts[0]} vs {experiment.groupCounts[1]}
        </span>
        {experiment.dateRangeStart || experiment.dateRangeEnd ? (
          <span className="text-[0.68rem] text-muted">
            {experiment.dateRangeStart ?? "start"} → {experiment.dateRangeEnd ?? "ongoing"}
          </span>
        ) : (
          <span className="text-[0.68rem] text-muted">All dates</span>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <span className="text-[0.68rem] text-muted">
          Updated {formatDate(experiment.updatedAt, timezone)}
        </span>
        <div className="flex flex-wrap items-center gap-1">
          <Link
            href={`/experiments/${experiment.id}`}
            className={buttonVariants({ variant: "secondary", size: "sm" })}
          >
            View results
          </Link>
          <Link
            href={`/experiments/new?from=${experiment.id}`}
            className={buttonVariants({ variant: "ghost", size: "sm" })}
          >
            <RotateCcw aria-hidden="true" className="size-3.5" />
            Repeat
          </Link>
        </div>
      </div>
    </article>
  );
}
