import Link from "next/link";
import { History } from "lucide-react";
import type { ExerciseComparison } from "@/lib/analytics/comparison";
import type { Units } from "@/lib/types";
import { formatDate, formatNumber, fromKg } from "@/lib/utils";

function formatLoadKg(kg: number | null, units: Units, digits = 1): string {
  if (kg === null) return "—";
  return `${formatNumber(fromKg(kg, units), digits)} ${units}`;
}

function signedLoadKg(delta: number, units: Units, digits = 1): string {
  const value = fromKg(delta, units);
  const rounded = Number(value.toFixed(digits));
  const sign = rounded > 0 ? "+" : "";
  return `${sign}${formatNumber(value, digits)} ${units}`;
}

function signedCount(delta: number): string {
  return `${delta > 0 ? "+" : ""}${delta}`;
}

/**
 * Shows each exercise in a finished workout next to the most recent earlier
 * comparable session. Descriptive deltas only; no causal or progress claims.
 */
export function PreviousSessionComparison({
  comparisons,
  units,
}: {
  comparisons: ExerciseComparison[];
  units: Units;
}) {
  return (
    <section className="surface-card mb-5 p-4 md:p-5" aria-labelledby="previous-session-heading">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="eyebrow">Review</p>
          <h2
            id="previous-session-heading"
            className="mt-1 flex items-center gap-2 text-lg font-bold tracking-tight"
          >
            <History aria-hidden="true" className="size-4 text-accent" />
            Compared with previous session
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
            Each exercise is compared with its most recent earlier completed session that logged the
            same exercise, metric and load convention. Differences are descriptive observations, not
            proof of progress or cause.
          </p>
        </div>
      </div>

      {comparisons.length === 0 ? (
        <p className="mt-4 text-sm text-muted">
          This session has no completed working sets to compare. Warm-up, drop, failure and
          incomplete sets are excluded from comparisons.
        </p>
      ) : (
        <ul className="mt-4 grid gap-3">
          {comparisons.map((comparison) => (
            <li key={comparison.key} className="rounded-lg border border-line bg-bg p-3.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h3 className="text-sm font-bold">{comparison.name}</h3>
                {comparison.previous ? (
                  <Link
                    href={`/workouts/${comparison.previous.workoutId}`}
                    className="inline-flex min-h-6 items-center text-xs font-semibold text-accent underline-offset-4 hover:underline"
                  >
                    Previous: {formatDate(comparison.previous.date, comparison.previous.timezone)} ·{" "}
                    {comparison.previous.workoutTitle}
                  </Link>
                ) : (
                  <span className="text-xs text-muted">First recorded session for this exercise</span>
                )}
              </div>

              {comparison.previous ? (
                <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div>
                    <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
                      Estimated 1RM
                    </dt>
                    <dd className="mt-0.5 font-mono text-sm font-bold">
                      {comparison.e1rmUnsupportedReason ? (
                        <span className="font-sans text-xs font-semibold text-muted">
                          Not supported
                        </span>
                      ) : (
                        <>
                          {formatLoadKg(comparison.current.e1rm, units)}
                          {comparison.e1rmDelta !== null ? (
                            <span className="ml-1.5 font-mono text-xs font-semibold text-muted">
                              ({signedLoadKg(comparison.e1rmDelta, units)})
                            </span>
                          ) : null}
                        </>
                      )}
                    </dd>
                    {comparison.e1rmDelta !== null ? (
                      <p className="mt-0.5 text-[0.68rem] text-muted">
                        Previous {formatLoadKg(comparison.previous.e1rm, units)}
                      </p>
                    ) : null}
                  </div>

                  <div>
                    <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
                      Working-set volume
                    </dt>
                    <dd className="mt-0.5 font-mono text-sm font-bold">
                      {comparison.volumeUnsupportedReason ? (
                        <span className="font-sans text-xs font-semibold text-muted">
                          Not supported
                        </span>
                      ) : (
                        <>
                          {formatLoadKg(comparison.current.volumeKg, units, 0)}
                          {comparison.volumeDeltaKg !== null ? (
                            <span className="ml-1.5 font-mono text-xs font-semibold text-muted">
                              ({signedLoadKg(comparison.volumeDeltaKg, units, 0)})
                            </span>
                          ) : null}
                        </>
                      )}
                    </dd>
                    {comparison.volumeDeltaKg !== null ? (
                      <p className="mt-0.5 text-[0.68rem] text-muted">
                        Previous {formatLoadKg(comparison.previous.volumeKg, units, 0)}
                      </p>
                    ) : null}
                  </div>

                  <div>
                    <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
                      Working sets
                    </dt>
                    <dd className="mt-0.5 font-mono text-sm font-bold">
                      {comparison.current.workingSetCount}
                      <span className="ml-1.5 font-mono text-xs font-semibold text-muted">
                        ({signedCount(comparison.workingSetDelta)})
                      </span>
                    </dd>
                    <p className="mt-0.5 text-[0.68rem] text-muted">
                      Previous {comparison.previous.workingSetCount}
                    </p>
                  </div>
                </dl>
              ) : (
                <p className="mt-2 text-xs leading-relaxed text-muted">
                  No earlier comparable session was found. This session becomes the reference for the
                  next time you log {comparison.name}.
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
