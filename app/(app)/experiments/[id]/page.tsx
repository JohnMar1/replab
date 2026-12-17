import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  CircleDot,
  Clock3,
  Edit3,
  FlaskConical,
  Info,
  ListChecks,
  RotateCcw,
  Target,
  XCircle,
} from "lucide-react";
import { setExperimentArchivedAction } from "@/app/actions/experiments";
import { DeleteExperimentButton } from "@/components/delete-experiment-button";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { getOutcome } from "@/lib/analytics/context";
import type { MetricUnit } from "@/lib/analytics/engine";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { describeExperimentFilters } from "@/lib/experiments/engine";
import { getExperimentResults } from "@/lib/experiments/service";
import type { Units } from "@/lib/types";
import { formatDate, formatDateTime, formatNumber, fromKg } from "@/lib/utils";
import { formatSeconds } from "@/lib/workouts/format";
import { conventionLabels, metricLabels } from "@/lib/workouts/metrics";

export const metadata: Metadata = { title: "Experiment" };
export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
}

function formatMetricValue(value: number, unit: MetricUnit, units: Units): string {
  if (unit === "kg") return `${formatNumber(fromKg(value, units), 1)} ${units}`;
  if (unit === "seconds") return formatSeconds(value);
  return `${formatNumber(value, 1)} ${unit}`;
}

function formatDifference(value: number, unit: MetricUnit, units: Units): string {
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${formatMetricValue(Math.abs(value), unit, units)}`;
}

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

function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold " +
        statusTone(status)
      }
    >
      <CheckCircle2 aria-hidden="true" className="size-3.5" />
      {status}
    </span>
  );
}

export default async function ExperimentDetailPage({ params, searchParams }: PageProps) {
  const user = await requireUser();
  const { id } = await params;
  const query = await searchParams;
  const view = await getExperimentResults(getDb(), user.id, id);
  if (!view) notFound();

  const { experiment, result } = view;
  const units = user.units as Units;
  const criteria = experiment.currentCriteria;
  const outcome = result.outcome ?? getOutcome(criteria.outcome);
  const unit: MetricUnit = outcome?.unit ?? "kg";
  const unitLabel = unit === "kg" ? units : unit;
  const isArchived = experiment.status === "archived";
  const currentVersion =
    experiment.versions.find((version) => version.version === experiment.registrationVersion) ??
    experiment.versions[0];
  const outcomeLabel = outcome?.label ?? criteria.outcome;

  return (
    <div className="animate-fade-rise">
      <PageHeader
        eyebrow="Experiment"
        title={experiment.title}
        description={
          experiment.question ??
          "No question text was saved with this experiment. Review the registered criteria, results and observation membership below."
        }
        actions={
          <>
            {!isArchived ? (
              <Link
                href={`/experiments/${experiment.id}/edit`}
                className={buttonVariants({ variant: "secondary", size: "sm" })}
              >
                <Edit3 aria-hidden="true" className="size-4" />
                Edit criteria
              </Link>
            ) : null}
            <Link
              href={`/experiments/new?from=${experiment.id}`}
              className={buttonVariants({ variant: "secondary", size: "sm" })}
            >
              <RotateCcw aria-hidden="true" className="size-4" />
              Repeat
            </Link>
            <form action={setExperimentArchivedAction}>
              <input type="hidden" name="experimentId" value={experiment.id} />
              <input type="hidden" name="archived" value={isArchived ? "false" : "true"} />
              <button type="submit" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                {isArchived ? (
                  <ArchiveRestore aria-hidden="true" className="size-4" />
                ) : (
                  <Archive aria-hidden="true" className="size-4" />
                )}
                {isArchived ? "Restore" : "Archive"}
              </button>
            </form>
            <DeleteExperimentButton experimentId={experiment.id} title={experiment.title} />
          </>
        }
      />

      {query.saved === "1" ? (
        <p
          role="status"
          className="mb-5 flex items-start gap-2 rounded-lg border border-accent/35 bg-accent-soft px-3.5 py-3 text-sm text-accent"
        >
          <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            Experiment saved. Criteria version {experiment.registrationVersion} is current and
            observation membership has been refreshed from your completed workouts.
          </span>
        </p>
      ) : null}

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <span
          className={
            "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold " +
            (isArchived
              ? "border-line bg-surface-2 text-muted"
              : "border-accent/35 bg-accent-soft text-accent")
          }
        >
          {isArchived ? (
            <Archive aria-hidden="true" className="size-3.5" />
          ) : (
            <CircleDot aria-hidden="true" className="size-3.5" />
          )}
          {isArchived ? "Archived" : "Active"}
        </span>
        <span
          className={
            "inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold " +
            timingTone(result.timing.kind)
          }
        >
          {result.timing.label}
        </span>
        <span className="rounded-full border border-line bg-surface-2 px-2.5 py-1 font-mono text-xs font-semibold text-muted">
          Criteria v{experiment.registrationVersion}
        </span>
        {experiment.archivedAt ? (
          <span className="text-xs text-muted">
            Archived {formatDate(experiment.archivedAt, user.timezone)}
          </span>
        ) : null}
      </div>

      <section aria-labelledby="results-heading">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="eyebrow">Results</p>
            <h2 id="results-heading" className="mt-1 text-xl font-extrabold tracking-tight">
              Observational comparison
            </h2>
            <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted">
              {result.timing.description} {result.caveats[0]}
            </p>
          </div>
          <StatusBadge status={result.status} />
        </div>

        {!result.supported ? (
          <p className="mt-4 flex items-start gap-2.5 rounded-lg border border-warn/40 bg-warn/10 px-3.5 py-3 text-sm leading-relaxed text-warn">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>{result.unsupportedReason ?? "This experiment cannot be computed right now."}</span>
          </p>
        ) : null}

        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <article className="surface-card p-4 md:p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold">Included observations</h3>
              <Target aria-hidden="true" className="size-4 text-accent" />
            </div>
            <p className="mt-3 font-mono text-3xl font-extrabold tracking-tight">
              {result.includedCount}
              {criteria.targetN ? (
                <span className="ml-1.5 text-base font-normal text-muted">/ {criteria.targetN}</span>
              ) : null}
            </p>
            <p className="mt-1 text-xs text-muted">
              {criteria.targetN ? `Your target: ${criteria.targetN} observations. ` : "No target set. "}
              {result.excludedCount} excluded across {result.totalCompletedWorkouts} completed workout
              {result.totalCompletedWorkouts === 1 ? "" : "s"}.
            </p>
          </article>

          {result.groups.map((group, index) => (
            <article key={group.label} className="surface-card p-4 md:p-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold">{group.label}</h3>
                <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.68rem] font-semibold text-muted">
                  n = {group.n}
                </span>
              </div>
              <p className="mt-3 font-mono text-3xl font-extrabold tracking-tight">
                {group.median === null ? "—" : formatMetricValue(group.median, unit, units)}
              </p>
              <p className="mt-1 text-xs text-muted">
                Median · IQR{" "}
                {group.iqr === null
                  ? "needs at least 4 observations"
                  : `${formatMetricValue(group.iqr[0], unit, units)} – ${formatMetricValue(group.iqr[1], unit, units)}`}
              </p>
              <p className="mt-1 text-[0.68rem] text-muted">
                Group {index + 1} of {experiment.categories.groups.join(" vs ")}
              </p>
            </article>
          ))}
        </div>

        <div className="surface-card mt-4 p-4 md:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold">
                {result.groups[0].label} minus {result.groups[1].label}
              </h3>
              <p className="mt-0.5 text-xs text-muted">
                Median difference · {outcomeLabel} · {unitLabel}
              </p>
            </div>
            <StatusBadge status={result.status} />
          </div>

          {result.difference === null ? (
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
              No difference estimate is shown because at least one group has fewer than 3 included
              observations. This means there is not enough data — not that the difference is zero.
            </p>
          ) : (
            <div className="mt-3">
              <p className="font-mono text-3xl font-extrabold tracking-tight">
                {formatDifference(result.difference, unit, units)}
              </p>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted">
                {result.differencePercent !== null && result.differenceDenominatorLabel
                  ? `${result.difference > 0 ? "+" : result.difference < 0 ? "−" : ""}${formatNumber(
                      Math.abs(result.differencePercent),
                      1,
                    )}% relative to the ${result.differenceDenominatorLabel} median. `
                  : ""}
                {result.status === "Exploratory comparison"
                  ? "Small sample: exploratory only. Treat this as a prompt for further observation rather than a stable effect."
                  : "Descriptive association only — this does not show that the factor caused the difference."}
              </p>
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2 text-[0.68rem] text-muted">
            <span className="rounded-full border border-line bg-bg px-2.5 py-1">
              n = {result.groups[0].n} vs {result.groups[1].n}
            </span>
            <span className="rounded-full border border-line bg-bg px-2.5 py-1">
              {result.missingContext} missing factor value{result.missingContext === 1 ? "" : "s"}
            </span>
            <span className="rounded-full border border-line bg-bg px-2.5 py-1">
              threshold: &lt;3 insufficient · 3–7 exploratory · 8+ descriptive
            </span>
          </div>
        </div>

        <aside
          aria-labelledby="experiment-caveats-heading"
          className="surface-card mt-4 p-4 md:p-5"
        >
          <h3 id="experiment-caveats-heading" className="text-sm font-bold">
            Caveats & interpretation
          </h3>
          <ul className="mt-2.5 grid gap-2 text-xs leading-relaxed text-muted sm:grid-cols-2">
            {result.caveats.map((caveat) => (
              <li key={caveat} className="flex items-start gap-2">
                <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" />
                <span>{caveat}</span>
              </li>
            ))}
          </ul>
        </aside>
      </section>

      <section aria-labelledby="criteria-heading" className="mt-10">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <article className="surface-card p-4 md:p-5">
            <p className="eyebrow">Criteria</p>
            <h2 id="criteria-heading" className="mt-1 text-xl font-extrabold tracking-tight">
              Registered comparison
            </h2>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <div className="rounded-lg border border-line bg-bg px-3 py-2.5 sm:col-span-2">
                <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
                  Exercise
                </dt>
                <dd className="mt-0.5 font-semibold">{criteria.exerciseName}</dd>
                <dd className="mt-0.5 text-xs text-muted">
                  {metricLabels[criteria.metric] ?? criteria.metric}
                  {criteria.convention
                    ? ` · ${conventionLabels[criteria.convention] ?? criteria.convention}`
                    : " · load convention unknown"}
                </dd>
              </div>
              <div className="rounded-lg border border-line bg-bg px-3 py-2.5">
                <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
                  Context factor
                </dt>
                <dd className="mt-0.5 font-semibold">{result.factor.label}</dd>
                <dd className="mt-0.5 text-xs text-muted">
                  “{criteria.categories[0]}” vs “{criteria.categories[1]}”
                </dd>
              </div>
              <div className="rounded-lg border border-line bg-bg px-3 py-2.5">
                <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
                  Outcome
                </dt>
                <dd className="mt-0.5 font-semibold">{outcomeLabel}</dd>
                <dd className="mt-0.5 text-xs text-muted">Reported in {unitLabel}</dd>
              </div>
              <div className="rounded-lg border border-line bg-bg px-3 py-2.5">
                <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
                  Date window
                </dt>
                <dd className="mt-0.5 font-mono text-xs">
                  {criteria.dateRangeStart ?? "Any start"} → {criteria.dateRangeEnd ?? "Any end"}
                </dd>
                <dd className="mt-0.5 text-[0.68rem] text-muted">
                  Local workout dates · timezone snapshot {criteria.timezone}
                </dd>
              </div>
              <div className="rounded-lg border border-line bg-bg px-3 py-2.5">
                <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
                  Target observations
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-bold">
                  {criteria.targetN ?? "Not set"}
                </dd>
              </div>
              <div className="rounded-lg border border-line bg-bg px-3 py-2.5 sm:col-span-2">
                <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
                  Matching filters
                </dt>
                <dd className="mt-0.5 text-xs leading-relaxed">{describeExperimentFilters(criteria)}</dd>
              </div>
              <div className="rounded-lg border border-line bg-bg px-3 py-2.5 sm:col-span-2">
                <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
                  Factor definition
                </dt>
                <dd className="mt-0.5 text-xs leading-relaxed text-muted">
                  {criteria.factorDescription}
                </dd>
              </div>
            </dl>
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-line bg-bg px-3.5 py-3 text-xs leading-relaxed text-muted">
              <Clock3 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent" />
              <p>
                <span className="font-semibold text-ink">{result.timing.label}:</span>{" "}
                {result.timing.description} Registered{" "}
                {formatDateTime(currentVersion.createdAt, criteria.timezone)} (local date{" "}
                {result.timing.registeredDateKey}).
              </p>
            </div>
          </article>

          <article className="surface-card p-4 md:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="eyebrow">Version history</p>
                <h2 className="mt-1 text-xl font-extrabold tracking-tight">
                  Criteria snapshots
                </h2>
              </div>
              <span className="rounded-full border border-line bg-surface-2 px-2.5 py-1 font-mono text-[0.68rem] font-semibold text-muted">
                {experiment.versions.length} version{experiment.versions.length === 1 ? "" : "s"}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Each change to functional criteria records a new immutable snapshot. Observation
              membership remains attached to the version that produced it.
            </p>

            <ol className="mt-4 grid gap-3">
              {experiment.versions.map((version) => {
                const versionCriteria = version.criteria;
                const versionOutcome =
                  getOutcome(versionCriteria.outcome)?.label ?? versionCriteria.outcome;
                const isCurrent = version.version === experiment.registrationVersion;
                return (
                  <li
                    key={version.id}
                    className={
                      "rounded-xl border px-3.5 py-3 " +
                      (isCurrent ? "border-accent/35 bg-accent-soft/30" : "border-line bg-bg")
                    }
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold">v{version.version}</span>
                        {isCurrent ? (
                          <span className="rounded-full border border-accent/35 bg-accent-soft px-2 py-0.5 text-[0.62rem] font-semibold text-accent">
                            Current
                          </span>
                        ) : null}
                        <span
                          className={
                            "rounded-full border px-2 py-0.5 text-[0.62rem] font-semibold " +
                            timingTone(version.timing.kind)
                          }
                        >
                          {version.timing.label}
                        </span>
                      </div>
                      <span className="text-[0.68rem] text-muted">
                        {formatDateTime(version.createdAt, versionCriteria.timezone)}
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-muted">
                      <span className="font-semibold text-ink">
                        {versionCriteria.exerciseName}
                      </span>{" "}
                      · {versionOutcome} · {versionCriteria.factor} (“{versionCriteria.categories[0]}”
                      vs “{versionCriteria.categories[1]}”)
                    </p>
                    <p className="mt-1 text-[0.68rem] leading-relaxed text-muted">
                      {describeExperimentFilters(versionCriteria)} · target{" "}
                      {versionCriteria.targetN ?? "none"} · dates{" "}
                      {versionCriteria.dateRangeStart ?? "any"} → {versionCriteria.dateRangeEnd ?? "any"}
                    </p>
                  </li>
                );
              })}
            </ol>
          </article>
        </div>
      </section>

      <section aria-labelledby="membership-heading" className="mt-10">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="eyebrow">Traceability</p>
            <h2 id="membership-heading" className="mt-1 text-xl font-extrabold tracking-tight">
              Observation membership
            </h2>
            <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted">
              One row per completed workout evaluated against criteria version{" "}
              {experiment.registrationVersion}. Included rows contribute one outcome value to their
              group; excluded rows stay listed with their reason.
            </p>
          </div>
          <span className="rounded-full border border-line bg-surface-2 px-2.5 py-1 text-[0.68rem] font-semibold text-muted">
            Personal log only · synthetic sample data never included
          </span>
        </div>

        {result.excludedReasons.length > 0 ? (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-muted">Excluded by reason:</span>
            {result.excludedReasons.map((reason) => (
              <span
                key={reason.reason}
                className="rounded-full border border-line bg-surface-2 px-2.5 py-1 text-xs text-muted"
              >
                {reason.label}: {reason.count}
              </span>
            ))}
          </div>
        ) : null}

        <div className="surface-card mt-4 p-4 md:p-5">
          {result.observations.length === 0 ? (
            <p className="flex items-start gap-2 text-sm text-muted">
              <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              No completed workouts have been evaluated yet. Finish a session and this table will show
              its inclusion or exclusion reason.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[880px] text-left text-sm">
                <caption className="sr-only">
                  Observation membership for {experiment.title}, criteria version{" "}
                  {experiment.registrationVersion}
                </caption>
                <thead>
                  <tr className="border-b border-line text-xs uppercase tracking-wider text-muted">
                    <th scope="col" className="px-2 py-2 font-semibold">Date</th>
                    <th scope="col" className="px-2 py-2 font-semibold">Workout</th>
                    <th scope="col" className="px-2 py-2 font-semibold">Membership</th>
                    <th scope="col" className="px-2 py-2 font-semibold">Group</th>
                    <th scope="col" className="px-2 py-2 font-semibold">Outcome</th>
                    <th scope="col" className="px-2 py-2 font-semibold">Sets used</th>
                    <th scope="col" className="px-2 py-2 font-semibold">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {result.observations.map((row) => (
                    <tr key={row.workoutId} className="border-b border-line/60">
                      <td className="whitespace-nowrap px-2 py-2.5">
                        {formatDate(row.date, row.timezone)}
                      </td>
                      <td className="px-2 py-2.5">
                        <Link
                          href={`/workouts/${row.workoutId}`}
                          className="font-medium underline-offset-2 hover:text-accent hover:underline"
                        >
                          {row.title}
                        </Link>
                        <span className="block text-[0.68rem] text-muted">
                          {formatDateTime(row.date, row.timezone)}
                        </span>
                      </td>
                      <td className="px-2 py-2.5">
                        {row.included ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-accent/35 bg-accent-soft px-2 py-0.5 text-[0.66rem] font-semibold text-accent">
                            <CheckCircle2 aria-hidden="true" className="size-3" />
                            Included
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[0.66rem] font-semibold text-muted">
                            <XCircle aria-hidden="true" className="size-3" />
                            Excluded
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-2.5 text-xs">
                        {row.groupLabel ? (
                          row.groupLabel
                        ) : row.reason === "missing_context" ? (
                          <span className="text-warn">Unknown</span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 font-mono text-xs">
                        {row.value === null ? "—" : formatMetricValue(row.value, unit, units)}
                      </td>
                      <td className="px-2 py-2.5 font-mono text-xs">
                        {row.workingSetCountUsed ?? "—"}
                      </td>
                      <td className="px-2 py-2.5 text-xs text-muted">
                        {row.included ? "Included in comparison" : row.reasonLabel ?? "Excluded"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-3 flex items-start gap-2 text-[0.68rem] leading-relaxed text-muted">
            <ListChecks aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-accent" />
            <span>
              Unknown context stays unknown and is excluded for missingness rather than treated as
              zero or assigned to a group. Filters are applied to working sets before the per-session
              outcome is computed.
            </span>
          </p>
        </div>
      </section>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
        <Link href="/experiments" className={buttonVariants({ variant: "ghost", size: "sm" })}>
          <ArrowLeft aria-hidden="true" className="size-4" />
          Back to experiments
        </Link>
        {!isArchived ? (
          <Link
            href={`/experiments/${experiment.id}/edit`}
            className={buttonVariants({ variant: "secondary", size: "sm" })}
          >
            <FlaskConical aria-hidden="true" className="size-4" />
            Edit criteria
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        ) : null}
      </div>
    </div>
  );
}
