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
      <header className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 py-5 md:px-8">
        <BrandLink />
        <nav aria-label="Account" className="flex flex-wrap items-center gap-2">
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
      </header>

      <main className="mx-auto max-w-5xl px-5 pb-20 md:px-8">
        <div className="mb-6">
          <p className="eyebrow">Public demo / fictional records only</p>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight md:text-4xl">
            A complete training block, read like your own
          </h1>
          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted md:text-base">
            {workouts.length} synthetic sessions across {DEMO_WEEK_COUNT} weeks, generated
            deterministically in the repository. Explore how RepLab presents a session log, exercise
            trends and context comparisons. None of this is real user data, no demo entry is ever
            mixed with an account, and associations shown here are descriptive only - never causal.
          </p>
          <div className="mt-4 flex flex-wrap gap-2 text-xs">
            {[
              "Fictional athlete",
              "4 lifts + 3 accessories + timed hold",
              "One travel gap week",
              "Warm-up, failure, drop and partial sets",
              "Missing check-in fields kept unknown",
            ].map((item) => (
              <span
                key={item}
                className="rounded-full border border-line bg-surface-2 px-2.5 py-1 font-medium text-muted"
              >
                {item}
              </span>
            ))}
          </div>
        </div>

        <DemoExplorer
          workouts={workouts}
          demoNowIso={DEMO_NOW_ISO}
          weekCount={DEMO_WEEK_COUNT}
        />
      </main>
    </div>
  );
}
