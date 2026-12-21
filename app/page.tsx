import Link from "next/link";
import {
  ArrowRight,
  ChartNoAxesColumn,
  FlaskConical,
  Moon,
  ShieldCheck,
  Timer,
  Zap,
} from "lucide-react";
import { BrandLink } from "@/components/ui/logo";
import { buttonVariants } from "@/components/ui/button";
import { compareGroups, exerciseObservations } from "@/lib/analytics/metrics.js";
import { formatNumber } from "@/lib/utils";
import { syntheticWorkouts } from "@/fixtures/workouts.js";

function buildSamplePreview() {
  const observations = exerciseObservations(syntheticWorkouts, "bench");
  const comparison = compareGroups(observations, (context: { sleepHours?: number | null } | null) =>
    context?.sleepHours == null ? null : Number(context.sleepHours < 7),
  );
  return { observations, comparison };
}

export default function LandingPage() {
  const { observations, comparison } = buildSamplePreview();
  const longSleep = comparison.groups[0];
  const shortSleep = comparison.groups[1];
  const difference = comparison.difference;

  return (
    <div className="min-h-dvh">
      <header className="border-b border-line bg-surface/65">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 py-4 md:px-8 lg:px-10">
          <div>
            <BrandLink className="text-xl" />
            <p className="mt-1 pl-11 font-mono text-[0.58rem] font-semibold uppercase tracking-[0.16em] text-muted">
              Strength training journal
            </p>
          </div>
          <nav aria-label="Account" className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <Link href="/demo" className={buttonVariants({ variant: "ghost", size: "sm" })}>
            See demo
          </Link>
          <Link href="/sign-in" className={buttonVariants({ variant: "ghost", size: "sm" })}>
            Sign in
          </Link>
          <Link href="/sign-up" className={buttonVariants({ variant: "primary", size: "sm" })}>
            Create account
          </Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="relative overflow-hidden border-b border-line">
          <div aria-hidden="true" className="grid-noise pointer-events-none absolute inset-0 opacity-45 [mask-image:radial-gradient(ellipse_at_top_right,black,transparent_70%)]" />
          <div className="relative mx-auto grid max-w-[1440px] gap-10 px-5 py-12 sm:px-7 md:grid-cols-[1.05fr_0.95fr] md:items-center md:gap-12 md:px-8 md:py-20 lg:gap-16 lg:px-10 lg:py-24">
            <div className="animate-fade-rise">
              <p className="eyebrow inline-flex items-center gap-2 rounded-full border border-accent/25 bg-accent-soft px-3 py-1.5">
                <span className="size-1.5 rounded-full bg-accent" />
                Strength log · Training context · Honest comparisons
              </p>
              <h1 className="mt-5 max-w-3xl text-[clamp(2.7rem,6.3vw,5.25rem)] font-extrabold leading-[0.94] tracking-[-0.06em]">
                Track your training.
                <span className="mt-1 block text-accent">Understand your performance.</span>
              </h1>
              <p className="mt-6 max-w-xl text-base leading-relaxed text-muted md:text-lg">
                Workout logs tell you what you lifted. RepLab connects your actual performance to the
                conditions around each session — sleep, energy, meals, caffeine and training time — so
                you can explore your own patterns without duplicating your logs.
              </p>
              <div className="mt-8 flex flex-wrap gap-2.5">
                <Link href="/sign-up" className={buttonVariants({ variant: "primary", size: "lg" })}>
                  Start tracking <ArrowRight aria-hidden="true" className="size-4" />
                </Link>
                <Link href="/demo" className={buttonVariants({ variant: "outline", size: "lg" })}>
                  Try the synthetic demo
                </Link>
              </div>
              <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 border-t border-line pt-4 text-xs font-medium text-muted">
                <span className="inline-flex items-center gap-2"><ShieldCheck aria-hidden="true" className="size-3.5 text-accent" /> Private to your account</span>
                <span className="inline-flex items-center gap-2"><Timer aria-hidden="true" className="size-3.5 text-accent" /> Context is optional</span>
                <span>No historical data needed</span>
              </div>
            </div>

            <aside className="dark-feature-card animate-fade-rise rounded-[1.5rem] border p-5 md:p-6 lg:p-7" aria-label="Sample context comparison">
              <div className="flex items-center justify-between gap-3">
                <p className="eyebrow">Sample comparison</p>
                <span className="rounded-full border border-line bg-white/5 px-2.5 py-1 font-mono text-[0.62rem] font-semibold text-muted">
                  Synthetic data
                </span>
              </div>
              <h2 className="mt-4 text-xl font-bold tracking-tight">Bench press <span className="font-normal text-muted">/</span> Sleep duration</h2>
              <p className="mt-1 text-sm text-muted">
                Estimated 1RM (Epley) from {observations.length} sample sessions.
              </p>

              <div className="mt-5 grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-line bg-surface-2/80 p-3.5 sm:p-4">
                  <p className="flex items-center gap-1.5 text-[0.68rem] font-semibold text-muted">
                    <Moon aria-hidden="true" className="size-3.5 text-accent" /> 7 h or more
                  </p>
                  <p className="mt-3 font-mono text-3xl font-bold tracking-tight sm:text-4xl">
                    {longSleep.median === null ? "—" : formatNumber(longSleep.median)}
                    <span className="ml-1 text-sm font-normal text-muted">kg</span>
                  </p>
                  <p className="mt-1 text-xs text-muted">Median · n = {longSleep.n}</p>
                </div>
                <div className="rounded-xl border border-line bg-surface-2/80 p-3.5 sm:p-4">
                  <p className="flex items-center gap-1.5 text-[0.68rem] font-semibold text-muted">
                    <Moon aria-hidden="true" className="size-3.5 text-muted" /> Under 7 h
                  </p>
                  <p className="mt-3 font-mono text-3xl font-bold tracking-tight sm:text-4xl">
                    {shortSleep.median === null ? "—" : formatNumber(shortSleep.median)}
                    <span className="ml-1 text-sm font-normal text-muted">kg</span>
                  </p>
                  <p className="mt-1 text-xs text-muted">Median · n = {shortSleep.n}</p>
                </div>
              </div>

              <div className="mt-4 rounded-xl border border-accent/30 bg-accent-soft px-3.5 py-3.5">
                <p className="text-sm font-semibold">
                  {comparison.status}
                  {difference !== null ? (
                    <span className="ml-2 font-mono">{difference > 0 ? "+" : ""}{formatNumber(difference)} kg</span>
                  ) : null}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  Observed difference only. Training trends, routine changes and fatigue can influence
                  results, and {comparison.missing} session without a check-in stays unknown.
                </p>
              </div>
            </aside>
          </div>
        </section>

        <section className="mx-auto max-w-[1440px] px-5 py-14 sm:px-7 md:px-8 md:py-20 lg:px-10" aria-labelledby="how-heading">
          <p className="eyebrow">Built for lifters who log consistently</p>
          <h2 id="how-heading" className="mt-3 max-w-2xl text-3xl font-extrabold tracking-[-0.045em] md:text-4xl">
            A fast logbook first. A transparent lens second.
          </h2>
          <div className="mt-9 grid gap-3.5 md:grid-cols-3">
            <article className="surface-card p-5 transition-transform duration-200 hover:-translate-y-1 md:p-6">
              <span className="grid size-11 place-items-center rounded-xl bg-accent-soft text-accent">
                <Timer aria-hidden="true" className="size-5" />
              </span>
              <h3 className="mt-4 text-lg font-bold">Log sets without friction</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Start from a routine or an empty session. Enter load and reps, mark sets complete,
                track RPE and rest. Drafts save after every change so an interrupted session resumes.
              </p>
            </article>
            <article className="surface-card p-5 transition-transform duration-200 hover:-translate-y-1 md:p-6">
              <span className="grid size-11 place-items-center rounded-xl bg-accent-soft text-accent">
                <Zap aria-hidden="true" className="size-5" />
              </span>
              <h3 className="mt-4 text-lg font-bold">Capture context in seconds</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                An optional check-in records sleep, energy, meal timing and caffeine. Skip any field:
                unknown stays unknown and is never treated as zero or a “no”.
              </p>
            </article>
            <article className="surface-card p-5 transition-transform duration-200 hover:-translate-y-1 md:p-6">
              <span className="grid size-11 place-items-center rounded-xl bg-accent-soft text-accent">
                <ChartNoAxesColumn aria-hidden="true" className="size-5" />
              </span>
              <h3 className="mt-4 text-lg font-bold">Compare honestly</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Explore estimated 1RM by sleep, energy, caffeine and more. Every comparison shows group
                sizes, missing rows and caveats — with small samples labelled exploratory, never proof.
              </p>
            </article>
          </div>
        </section>

        <section className="border-y border-line bg-surface/75">
          <div className="mx-auto grid max-w-[1440px] gap-10 px-5 py-14 sm:px-7 md:grid-cols-2 md:px-8 md:py-20 lg:px-10">
            <div>
              <p className="eyebrow">Statistical guardrails</p>
              <h2 className="mt-3 text-3xl font-extrabold tracking-[-0.045em] md:text-4xl">
                Observations, not verdicts.
              </h2>
              <p className="mt-4 max-w-lg text-sm leading-relaxed text-muted md:text-base">
                RepLab is built for personal exploration. Computations are deterministic and visible:
                Epley estimated 1RM for comparable weighted working sets only, warm-ups excluded, and
                at most one observation per workout per exercise.
              </p>
              <Link href="/demo" className="mt-6 inline-flex items-center gap-2 font-semibold text-accent underline-offset-4 hover:underline">
                Inspect the synthetic demo data <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            </div>
            <ul className="grid content-start gap-3 text-sm">
              <li className="flex gap-3 rounded-xl border border-line bg-bg p-3.5">
                <span className="font-mono text-xs font-bold text-muted">n &lt; 3</span>
                <span><strong className="text-ink">Insufficient observations.</strong> <span className="text-muted">No difference is shown.</span></span>
              </li>
              <li className="flex gap-3 rounded-xl border border-line bg-bg p-3.5">
                <span className="font-mono text-xs font-bold text-warn">3–7</span>
                <span><strong className="text-ink">Exploratory comparison.</strong> <span className="text-muted">Directional only; small samples are noisy.</span></span>
              </li>
              <li className="flex gap-3 rounded-xl border border-line bg-bg p-3.5">
                <span className="font-mono text-xs font-bold text-accent">8+</span>
                <span><strong className="text-ink">Descriptive comparison.</strong> <span className="text-muted">Still observational — never a causal claim.</span></span>
              </li>
              <li className="flex gap-3 rounded-xl border border-line bg-bg p-3.5">
                <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent" />
                <span className="text-muted">
                  Your workouts are private to your account. The public demo uses fictional records only.
                </span>
              </li>
              <li className="flex gap-3 rounded-xl border border-line bg-bg p-3.5">
                <FlaskConical aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent" />
                <span className="text-muted">
                  Save observational experiments with versioned criteria and track naturally occurring sessions.
                </span>
              </li>
            </ul>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-[1440px] flex-col gap-2 px-5 py-8 text-xs text-muted sm:flex-row sm:items-center sm:justify-between sm:px-7 md:px-8 lg:px-10">
        <p>RepLab · Track your training. Understand your performance.</p>
        <p>
          <Link href="/demo" className="underline-offset-4 hover:text-ink hover:underline">Synthetic demo</Link>
          {" · "}
          <Link href="/sign-up" className="underline-offset-4 hover:text-ink hover:underline">Create account</Link>
        </p>
      </footer>
    </div>
  );
}
