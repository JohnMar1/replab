import Link from "next/link";
import { ChevronDown, Info, Lightbulb } from "lucide-react";
import type { Insight, SampleTier } from "@/lib/analytics/insights";
import { formatDate } from "@/lib/utils";

const TIER_STYLES: Record<SampleTier, string> = {
  insufficient: "border-line bg-surface-2 text-muted",
  exploratory: "border-warn/40 bg-warn/10 text-warn",
  descriptive: "border-accent/40 bg-accent-soft text-accent",
};

export function SampleTierBadge({
  tier,
  label,
  className = "",
}: {
  tier: SampleTier;
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${TIER_STYLES[tier]} ${className}`}
    >
      {label ?? tier}
    </span>
  );
}

const KIND_LABELS: Record<Insight["kind"], string> = {
  consistency: "Consistency",
  duration: "Session duration",
  strength: "Strength trend",
  context: "Context association",
};

export function InsightsPanel({
  insights,
  linkWorkouts = true,
  eyebrow = "Traceable insights",
  heading = "Insights from your logs",
  description = "Deterministic, descriptive summaries built only from your completed workouts. Every insight shows its sample size, a sample-size label, caveats and the sessions behind it — no predictions, composite scores or causal claims.",
  className = "mt-5",
}: {
  insights: Insight[];
  linkWorkouts?: boolean;
  eyebrow?: string;
  heading?: string;
  description?: string;
  className?: string;
}) {
  return (
    <section className={`${className} min-w-0`} aria-labelledby="insights-heading">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <p className="eyebrow flex items-center gap-1.5">
            <Lightbulb aria-hidden="true" className="size-3.5 text-accent" />
            {eyebrow}
          </p>
          <h2 id="insights-heading" className="mt-1 text-xl font-extrabold tracking-tight">
            {heading}
          </h2>
          <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted">{description}</p>
        </div>
      </div>

      {insights.length === 0 ? (
        <div className="surface-card mt-4 p-5 text-sm text-muted">
          No insights yet. Finish a session to start building descriptive summaries.
        </div>
      ) : (
        <div className="mt-4 grid min-w-0 gap-3 lg:grid-cols-2">
          {insights.map((insight, index) => (
            <article
              key={insight.id}
              className="surface-card min-w-0 p-4 md:p-5"
              aria-labelledby={`insight-${index}-title`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="eyebrow">{KIND_LABELS[insight.kind]}</p>
                  <h3
                    id={`insight-${index}-title`}
                    className="mt-1 text-base font-bold tracking-tight"
                  >
                    {insight.title}
                  </h3>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <span className="rounded-full border border-line bg-surface-2 px-2 py-1 font-mono text-[0.68rem] text-muted">
                    n = {insight.sampleSize}
                  </span>
                  <SampleTierBadge tier={insight.status} label={insight.statusLabel} />
                </div>
              </div>

              <p className="mt-2.5 text-sm leading-relaxed">{insight.statement}</p>

              <p className="mt-2.5 flex items-start gap-1.5 text-xs leading-relaxed text-muted">
                <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                <span>{insight.caveat}</span>
              </p>

              {insight.evidence.length > 0 ? (
                <details className="group mt-3 rounded-lg border border-line bg-bg">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-ink [&::-webkit-details-marker]:hidden">
                    <span>
                      Supporting sessions ({insight.evidenceCount} observation
                      {insight.evidenceCount === 1 ? "" : "s"})
                    </span>
                    <ChevronDown
                      aria-hidden="true"
                      className="size-4 shrink-0 text-muted transition group-open:rotate-180"
                    />
                  </summary>
                  <ul className="grid gap-1.5 border-t border-line p-3 text-xs">
                    {insight.evidence.map((evidence, index) => (
                      <li
                        key={`${evidence.workoutId}-${index}`}
                        className="flex flex-wrap items-start justify-between gap-x-3 gap-y-0.5"
                      >
                        <span className="min-w-0 leading-snug">
                          {linkWorkouts ? (
                            <Link
                              href={`/workouts/${evidence.workoutId}`}
                              className="font-semibold underline-offset-2 hover:text-accent hover:underline"
                            >
                              {evidence.title}
                            </Link>
                          ) : (
                            <span className="font-semibold">{evidence.title}</span>
                          )}
                          {evidence.detail ? (
                            <span className="block text-muted">{evidence.detail}</span>
                          ) : null}
                        </span>
                        <span className="whitespace-nowrap font-mono text-[0.66rem] text-muted">
                          {formatDate(evidence.startAt, evidence.timezone)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : (
                <p className="mt-3 text-xs text-muted">No contributing completed sessions yet.</p>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
