import Link from "next/link";
import { ChevronRight, FlaskConical, Info } from "lucide-react";
import type { Insight, SampleTier } from "@/lib/analytics/insights";
import { formatDate } from "@/lib/utils";

export function tierTone(tier: SampleTier): string {
  if (tier === "descriptive") return "border-accent/40 bg-accent-soft text-accent";
  if (tier === "exploratory") return "border-warn/40 bg-warn/10 text-warn";
  return "border-line bg-surface-2 text-muted";
}

export function InsightStatusBadge({ tier, label }: { tier: SampleTier; label: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[0.68rem] font-semibold ${tierTone(tier)}`}
    >
      {label}
    </span>
  );
}

export function InsightsPanel({
  insights,
  idPrefix = "insights",
  title = "Insights from your log",
  description = "Deterministic observations from your completed workouts. Each one shows its sample size, sample tier, caveats and the sessions behind it — descriptive only, never causal.",
  linkWorkouts = true,
  emptyText = "Finish a few workouts to generate traceable insights from your own log.",
}: {
  insights: Insight[];
  idPrefix?: string;
  title?: string;
  description?: string;
  linkWorkouts?: boolean;
  emptyText?: string;
}) {
  const headingId = `${idPrefix}-heading`;
  return (
    <section className="mt-8 min-w-0" aria-labelledby={headingId}>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <p className="eyebrow flex items-center gap-2">
            <FlaskConical aria-hidden="true" className="size-3.5" />
            Traceable insights
          </p>
          <h2 id={headingId} className="mt-1 text-xl font-extrabold tracking-tight">
            {title}
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">{description}</p>
        </div>
        <span className="rounded-full border border-line bg-surface-2 px-2.5 py-1 text-[0.68rem] font-semibold text-muted">
          {insights.length} insight{insights.length === 1 ? "" : "s"}
        </span>
      </div>

      {insights.length === 0 ? (
        <p className="surface-card mt-4 px-4 py-4 text-sm text-muted">{emptyText}</p>
      ) : (
        <div className="mt-4 grid min-w-0 gap-3 md:grid-cols-2">
          {insights.map((insight) => (
            <article key={insight.id} className="surface-card min-w-0 p-4 md:p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="min-w-0 break-words text-base font-bold tracking-tight">
                  {insight.title}
                </h3>
                <InsightStatusBadge tier={insight.tier} label={insight.statusLabel} />
              </div>
              <p className="mt-2 break-words text-sm leading-relaxed text-ink">{insight.summary}</p>
              <p className="mt-2 inline-flex items-center rounded-md border border-line bg-bg px-2 py-0.5 font-mono text-[0.68rem] text-muted">
                n = {insight.sampleSize}
              </p>

              <details className="group mt-3 rounded-lg border border-line bg-bg px-3 py-2">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-ink">
                  <span>
                    Evidence ({insight.evidence.length} session
                    {insight.evidence.length === 1 ? "" : "s"})
                  </span>
                  <ChevronRight
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted transition-transform group-open:rotate-90"
                  />
                </summary>
                {insight.evidence.length === 0 ? (
                  <p className="mt-2 text-xs text-muted">
                    No individual sessions to list for this window.
                  </p>
                ) : (
                  <ul className="mt-2 grid gap-1.5">
                    {insight.evidence.map((item) => (
                      <li
                        key={`${item.workoutId}-${item.detail}`}
                        className="min-w-0 rounded-md border border-line/70 bg-surface px-2.5 py-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                          {linkWorkouts ? (
                            <Link
                              href={`/workouts/${item.workoutId}`}
                              className="min-w-0 break-words font-semibold underline-offset-2 hover:text-accent hover:underline"
                            >
                              {item.title}
                            </Link>
                          ) : (
                            <span className="min-w-0 break-words font-semibold">{item.title}</span>
                          )}
                          <span className="whitespace-nowrap font-mono text-[0.64rem] text-muted">
                            {formatDate(item.date, item.timezone)}
                          </span>
                        </div>
                        <p className="mt-0.5 break-words text-muted">{item.detail}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </details>

              <details className="group mt-2 rounded-lg border border-line bg-bg px-3 py-2">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-ink">
                  <span className="inline-flex items-center gap-1.5">
                    <Info aria-hidden="true" className="size-3.5 text-muted" />
                    Definitions &amp; caveats
                  </span>
                  <ChevronRight
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted transition-transform group-open:rotate-90"
                  />
                </summary>
                <ul className="mt-2 grid gap-1 text-[0.68rem] leading-relaxed text-muted">
                  {insight.definitions.map((line) => (
                    <li key={line} className="flex items-start gap-1.5">
                      <span aria-hidden="true" className="mt-1.5 size-1 shrink-0 rounded-full bg-muted" />
                      <span>{line}</span>
                    </li>
                  ))}
                  {insight.caveats.map((line) => (
                    <li key={line} className="flex items-start gap-1.5">
                      <span aria-hidden="true" className="mt-1.5 size-1 shrink-0 rounded-full bg-warn" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </details>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
