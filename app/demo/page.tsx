import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, FlaskConical } from "lucide-react";
import { BrandLink } from "@/components/ui/logo";
import { buttonVariants } from "@/components/ui/button";
import { compareGroups, exerciseObservations } from "@/lib/analytics/metrics.js";
import { formatDate, formatNumber } from "@/lib/utils";
import { syntheticWorkouts } from "@/fixtures/workouts.js";

export const metadata: Metadata = { title: "Synthetic demo" };

type SampleContext = { sleepHours?: number | null; energy?: number | null; caffeineUsed?: boolean | null } | null;

interface BenchObservation {
  id: string;
  title: string;
  date: string;
  timezone: string;
  value: number;
  context: SampleContext;
}

const factorCards: {
  key: string;
  label: string;
  groups: [string, string];
  classify: (context: SampleContext) => number | null;
}[] = [
  {
    key: "sleep",
    label: "Sleep duration",
    groups: ["7 h or more", "Under 7 h"],
    classify: (c) => (c?.sleepHours == null ? null : Number(c.sleepHours < 7)),
  },
  {
    key: "energy",
    label: "Energy",
    groups: ["Rated 4–5", "Rated 1–3"],
    classify: (c) => (c?.energy == null ? null : Number(c.energy < 4)),
  },
  {
    key: "caffeine",
    label: "Caffeine",
    groups: ["Used", "Did not use"],
    classify: (c) => (typeof c?.caffeineUsed !== "boolean" ? null : Number(!c.caffeineUsed)),
  },
];

export default function DemoPage() {
  const observations = exerciseObservations(syntheticWorkouts, "bench") as BenchObservation[];
  const comparisons = factorCards.map((factor) => ({
    factor,
    result: compareGroups(observations, factor.classify),
  }));
  const maxValue = Math.max(...observations.map((observation) => observation.value), 1);

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 py-5 md:px-8">
        <BrandLink />
        <nav aria-label="Account" className="flex flex-wrap items-center gap-2">
          <Link href="/" className={buttonVariants({ variant: "ghost", size: "sm" })}>
            Home
          </Link>
          <Link href="/sign-up" className={buttonVariants({ variant: "primary", size: "sm" })}>
            Start tracking
          </Link>
        </nav>
      </header>

      <main className="mx-auto max-w-5xl px-5 pb-20 md:px-8">
        <div className="mb-8">
          <p className="eyebrow">Public demo · fictional records only</p>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight md:text-4xl">
            Context explorer preview
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted md:text-base">
            Twelve synthetic bench press sessions drawn from the repository fixtures. They are shown to
            demonstrate how RepLab summarizes observations. None of this is real user data, and no demo
            entry is ever mixed with your account.
          </p>
        </div>

        <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
          <section className="surface-card p-5 md:p-6" aria-labelledby="chart-heading">
            <h2 id="chart-heading" className="text-lg font-bold tracking-tight">
              Estimated 1RM by session
            </h2>
            <p className="mt-1 text-sm text-muted">Epley estimate, kg · working sets only</p>
            <div
              role="img"
              aria-label="Estimated one-repetition maximum for twelve synthetic bench press sessions. Exact values are listed in the source table."
              className="mt-6 flex h-44 items-end gap-1 border-b border-line pb-0 sm:gap-2"
            >
              {observations.map((observation) => (
                <div
                  key={observation.id}
                  className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
                >
                  <span className="hidden font-mono text-[0.62rem] text-muted sm:block">
                    {formatNumber(observation.value)}
                  </span>
                  <div
                    className="w-full max-w-7 rounded-t-[3px] bg-accent"
                    style={{ height: `${Math.max(4, (observation.value / maxValue) * 100)}%` }}
                  />
                </div>
              ))}
            </div>
            <div className="mt-2 flex justify-between text-xs text-muted">
              <span>{formatDate(observations[0]?.date ?? "", "Europe/Prague")}</span>
              <span>{formatDate(observations.at(-1)?.date ?? "", "Europe/Prague")}</span>
            </div>
          </section>

          <section className="surface-card p-5 md:p-6" aria-labelledby="caveat-heading">
            <span className="grid size-10 place-items-center rounded-lg bg-accent-soft text-accent">
              <FlaskConical aria-hidden="true" className="size-5" />
            </span>
            <h2 id="caveat-heading" className="mt-4 text-lg font-bold tracking-tight">
              How to read comparisons
            </h2>
            <ul className="mt-3 grid gap-2.5 text-sm leading-relaxed text-muted">
              <li>Each completed workout contributes at most one observation.</li>
              <li>Warm-up sets and non-comparable exercises are excluded.</li>
              <li>Fewer than 3 observations per group shows no difference.</li>
              <li>Missing check-in fields stay unknown — they are never guessed.</li>
              <li>These are associations in your own data, not causal effects.</li>
            </ul>
          </section>
        </div>

        <section className="mt-6" aria-labelledby="factors-heading">
          <h2 id="factors-heading" className="text-lg font-bold tracking-tight">
            Bench press by context factor
          </h2>
          <p className="mt-1 text-sm text-muted">Median estimated 1RM per group, synthetic data.</p>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {comparisons.map(({ factor, result }) => (
              <article key={factor.key} className="surface-card p-5">
                <h3 className="text-sm font-bold">{factor.label}</h3>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {result.groups.map((group, index) => (
                    <div key={factor.groups[index]} className="rounded-lg border border-line bg-surface-2 p-3">
                      <p className="text-[0.7rem] font-semibold text-muted">{factor.groups[index]}</p>
                      <p className="mt-1.5 font-mono text-xl font-bold">
                        {group.median === null ? "—" : formatNumber(group.median)}
                        <span className="ml-1 text-xs font-normal text-muted">kg</span>
                      </p>
                      <p className="mt-0.5 text-[0.7rem] text-muted">n = {group.n}</p>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-xs leading-relaxed text-muted">
                  <span className="font-semibold text-ink">{result.status}.</span>{" "}
                  {result.difference === null
                    ? "Not enough observations in both groups."
                    : `Median difference ${result.difference > 0 ? "+" : ""}${formatNumber(result.difference)} kg.`}{" "}
                  {result.missing} missing context.
                </p>
              </article>
            ))}
          </div>
        </section>

        <details className="surface-card mt-6 p-5 md:p-6">
          <summary className="cursor-pointer text-sm font-bold">Source sessions and exact values</summary>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-wider text-muted">
                  <th scope="col" className="px-2 py-2 font-semibold">Session</th>
                  <th scope="col" className="px-2 py-2 font-semibold">Load × reps</th>
                  <th scope="col" className="px-2 py-2 font-semibold">e1RM</th>
                  <th scope="col" className="px-2 py-2 font-semibold">Sleep</th>
                  <th scope="col" className="px-2 py-2 font-semibold">Energy</th>
                  <th scope="col" className="px-2 py-2 font-semibold">Caffeine</th>
                </tr>
              </thead>
              <tbody>
                {syntheticWorkouts.map((workout) => {
                  const set = workout.exercises[0].sets[0];
                  const observation = observations.find((item) => item.id === workout.id);
                  return (
                    <tr key={workout.id} className="border-b border-line/60">
                      <td className="px-2 py-2.5">
                        <span className="block font-medium">{formatDate(workout.startAt, workout.timezone)}</span>
                        <span className="text-xs text-muted">Sample · {workout.id}</span>
                      </td>
                      <td className="px-2 py-2.5 font-mono">{set.load} kg × {set.reps}</td>
                      <td className="px-2 py-2.5 font-mono">{observation ? `${formatNumber(observation.value)} kg` : "—"}</td>
                      <td className="px-2 py-2.5">{workout.context.sleepHours == null ? "Unknown" : `${workout.context.sleepHours} h`}</td>
                      <td className="px-2 py-2.5">{workout.context.energy == null ? "Unknown" : `${workout.context.energy}/5`}</td>
                      <td className="px-2 py-2.5">
                        {workout.context.caffeineUsed == null ? "Unknown" : workout.context.caffeineUsed ? "Yes" : "No"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>

        <section className="mt-10 flex flex-col items-start justify-between gap-4 rounded-[0.9rem] border border-accent/30 bg-accent-soft p-6 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-lg font-bold tracking-tight">Log your own training</h2>
            <p className="mt-1 text-sm text-muted">
              Create an account to build routines, record workouts and explore your own context.
            </p>
          </div>
          <Link href="/sign-up" className={buttonVariants({ variant: "primary" })}>
            Create account <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </section>
      </main>
    </div>
  );
}
