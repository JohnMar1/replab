import type { Metadata } from "next";
import Link from "next/link";
import { BrandLink } from "@/components/ui/logo";
import { buttonVariants } from "@/components/ui/button";
import { DemoExplorer } from "@/components/demo-explorer";
import {
  buildDemoProgramWorkouts,
  DEMO_NOW_ISO,
  DEMO_WEEK_COUNT,
} from "@/fixtures/sample-program";

export const metadata: Metadata = {
  title: "Synthetic demo",
  description:
    "Explore a fictional 12-week training block in RepLab with session history, exercise trends and a context explorer.",
};

export default function DemoPage() {
  const workouts = buildDemoProgramWorkouts();

  return (
    <div className="min-h-dvh">
      <header className="border-b border-line bg-surface/70">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 py-4 md:px-8 lg:px-10">
          <BrandLink />
          <nav aria-label="Account" className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <Link href="/" className={buttonVariants({ variant: "ghost", size: "sm" })}>
            Home
          </Link>
          <Link href="/sign-in" className={buttonVariants({ variant: "secondary", size: "sm" })}>
            Sign in
          </Link>
          <Link href="/sign-up" className={buttonVariants({ variant: "primary", size: "sm" })}>
            Start tracking
          </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 pb-20 pt-7 sm:px-6 md:px-8 md:pt-10 lg:px-10">
        <section className="relative mb-7 overflow-hidden rounded-[1.4rem] border border-line bg-gradient-to-br from-surface via-surface to-accent-soft/50 p-5 sm:p-7 md:p-9">
          <div aria-hidden="true" className="grid-noise pointer-events-none absolute inset-0 opacity-35 [mask-image:radial-gradient(ellipse_at_top_right,black,transparent_70%)]" />
          <div className="relative grid gap-7 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
            <div className="max-w-3xl">
              <p className="eyebrow inline-flex items-center gap-2 rounded-full border border-accent/25 bg-accent-soft px-3 py-1.5">
                <span className="size-1.5 rounded-full bg-accent" />
                Public demo / fictional records only
              </p>
              <h1 className="mt-4 text-3xl font-extrabold leading-[1.04] tracking-[-0.05em] md:text-5xl">
                A complete training block, <span className="text-accent">read like your own</span>
              </h1>
              <p className="mt-4 max-w-3xl text-sm leading-relaxed text-muted md:text-base">
                {workouts.length} synthetic sessions across {DEMO_WEEK_COUNT} weeks, generated
                deterministically in the repository. Explore how RepLab presents a session log, exercise
                trends and context comparisons. None of this is real user data, no demo entry is ever
                mixed with an account, and associations shown here are descriptive only - never causal.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2 lg:min-w-64">
              <div className="rounded-xl border border-line bg-surface/80 p-3.5">
                <p className="font-mono text-[0.62rem] font-bold uppercase tracking-wider text-muted">Sample block</p>
                <p className="mt-1 font-mono text-2xl font-bold">{DEMO_WEEK_COUNT}<span className="ml-1 text-xs font-medium text-muted">weeks</span></p>
              </div>
              <div className="rounded-xl border border-line bg-surface/80 p-3.5">
                <p className="font-mono text-[0.62rem] font-bold uppercase tracking-wider text-muted">Sessions</p>
                <p className="mt-1 font-mono text-2xl font-bold">{workouts.length}<span className="ml-1 text-xs font-medium text-muted">fictional</span></p>
              </div>
            </div>
          </div>
          <div className="relative mt-5 flex flex-wrap gap-2 text-xs">
            {[
              "Fictional athlete",
              "4 lifts + 3 accessories + timed hold",
              "One travel gap week",
              "Warm-up, failure, drop and partial sets",
              "Missing check-in fields kept unknown",
            ].map((item) => (
              <span
                key={item}
                className="rounded-full border border-line bg-surface/80 px-2.5 py-1 font-medium text-muted"
              >
                {item}
              </span>
            ))}
          </div>
        </section>

        <DemoExplorer
          workouts={workouts}
          demoNowIso={DEMO_NOW_ISO}
          weekCount={DEMO_WEEK_COUNT}
        />
      </main>
    </div>
  );
}
