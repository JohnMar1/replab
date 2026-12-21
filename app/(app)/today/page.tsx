import type { Metadata } from "next";
import Link from "next/link";
import { and, count, desc, eq } from "drizzle-orm";
import { ArrowRight, ChartNoAxesColumn, Dumbbell, History, Plus } from "lucide-react";
import { startWorkoutAction } from "@/app/actions/workouts";
import { InsightsPanel } from "@/components/insights-panel";
import { Button, buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { buildInsights } from "@/lib/analytics/insights";
import { loadAnalyticsWorkouts } from "@/lib/analytics/repository";
import { getHevyConnectionSummary } from "@/lib/integrations/hevy/sync";
import { buildWeeklySessionGoalProgress } from "@/lib/goals/weekly-session";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { workouts } from "@/lib/db/schema";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Today" };
export const dynamic = "force-dynamic";

export default async function TodayPage() {
  const user = await requireUser();
  const db = getDb();
  const now = new Date();

  const [[active], [latest], [totals], hevyConnection] = await Promise.all([
    db
      .select()
      .from(workouts)
      .where(and(eq(workouts.userId, user.id), eq(workouts.status, "active")))
      .limit(1),
    db
      .select()
      .from(workouts)
      .where(and(eq(workouts.userId, user.id), eq(workouts.status, "completed")))
      .orderBy(desc(workouts.startAt))
      .limit(1),
    db
      .select({ total: count() })
      .from(workouts)
      .where(and(eq(workouts.userId, user.id), eq(workouts.status, "completed"))),
    getHevyConnectionSummary(db, user.id),
  ]);

  const today = new Intl.DateTimeFormat("en", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: user.timezone,
  }).format(new Date());

  const completedCount = Number(totals?.total ?? 0);
  const analyticsWorkouts = await loadAnalyticsWorkouts(db, user.id);
  const insights = buildInsights(analyticsWorkouts, {
    timezone: user.timezone || "UTC",
    now,
    weeks: 12,
  });
  const weeklyGoal = buildWeeklySessionGoalProgress(
    analyticsWorkouts,
    user.timezone || "UTC",
    user.weeklySessionGoal,
    now,
  );

  return (
    <div className="animate-fade-rise">
      <PageHeader
        eyebrow={today}
        title={`Welcome back, ${user.name.split(/\s+/)[0] || "lifter"}.`}
        description="Track your training. Understand your performance."
      />

      <section className="relative overflow-hidden rounded-[1rem] border border-accent/25 bg-gradient-to-br from-accent-soft via-surface to-surface p-6 md:p-8">
        <div aria-hidden="true" className="grid-noise pointer-events-none absolute inset-0 opacity-30 [mask-image:radial-gradient(ellipse_at_top_right,black,transparent_70%)]" />
        <div className="relative">
          <p className="eyebrow">{active ? "Workout in progress" : "Your next session"}</p>
          <h2 className="mt-2 max-w-xl text-2xl font-extrabold tracking-tight md:text-3xl">
            {active ? active.title : "Ready to train?"}
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
            {active
              ? `Started ${formatDate(active.startAt, user.timezone)}. Your draft is saved — continue logging where you left off.`
              : "Start from one of your routines or open an empty session and add exercises as you go."}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {active ? (
              <Link
                href={`/workouts/${active.id}`}
                className={buttonVariants({ variant: "primary", size: "lg" })}
              >
                Resume workout <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            ) : (
              <>
                <Link href="/train" className={buttonVariants({ variant: "primary", size: "lg" })}>
                  Go to Train <ArrowRight aria-hidden="true" className="size-4" />
                </Link>
                <form action={startWorkoutAction}>
                  <Button type="submit" variant="secondary" size="lg">
                    <Plus aria-hidden="true" className="size-4" />
                    Start empty session
                  </Button>
                </form>
              </>
            )}
          </div>
        </div>
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
        <section className="surface-card p-5">
          <p className="eyebrow">Sessions completed</p>
          <p className="mt-2 font-mono text-4xl font-bold tracking-tight">{completedCount}</p>
          <p className="mt-1 text-sm text-muted">
            {completedCount === 0 ? "Finish a session to start your history." : "Recorded in your workspace."}
          </p>
        </section>

        <section className="surface-card p-5">
          <p className="eyebrow flex items-center gap-2">
            <History aria-hidden="true" className="size-3.5" /> Latest workout
          </p>
          {latest ? (
            <>
              <h2 className="mt-2 text-lg font-bold tracking-tight">{latest.title}</h2>
              <p className="mt-1 text-sm text-muted">{formatDate(latest.startAt, latest.timezone)}</p>
              <Link
                href={`/workouts/${latest.id}`}
                className="mt-3 inline-flex min-h-6 items-center gap-1.5 text-sm font-semibold text-accent underline-offset-4 hover:underline"
              >
                View latest workout <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
            </>
          ) : (
            <>
              <h2 className="mt-2 text-lg font-bold tracking-tight">No finished workouts yet</h2>
              <p className="mt-1 text-sm text-muted">Your completed sessions will appear here and in History.</p>
            </>
          )}
        </section>

        <section className="surface-card p-5">
          <p className="eyebrow flex items-center gap-2">
            <ChartNoAxesColumn aria-hidden="true" className="size-3.5" /> Context explorer
          </p>
          <h2 className="mt-2 text-lg font-bold tracking-tight">Compare performance by conditions</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            See how estimated 1RM varies with sleep, energy, caffeine and training time — with group
            sizes and caveats always visible.
          </p>
          <Link href="/progress" className="mt-3 inline-flex min-h-6 items-center gap-1.5 text-sm font-semibold text-accent underline-offset-4 hover:underline">
            Open progress <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </section>

        <section className="surface-card p-5" aria-labelledby="weekly-goal-heading">
          <p className="eyebrow">Optional personal target</p>
          <h2 id="weekly-goal-heading" className="mt-2 text-lg font-bold tracking-tight">
            {weeklyGoal ? "Weekly sessions" : "Set a weekly goal"}
          </h2>
          {weeklyGoal ? (
            <>
              <p className="mt-1 font-mono text-2xl font-bold tracking-tight">
                {weeklyGoal.completedSessions}
                <span className="text-muted"> / {weeklyGoal.target}</span>
              </p>
              <div
                className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2"
                role="progressbar"
                aria-label="Weekly session goal progress"
                aria-valuemin={0}
                aria-valuemax={weeklyGoal.target}
                aria-valuenow={Math.min(weeklyGoal.completedSessions, weeklyGoal.target)}
              >
                <div
                  className="h-full rounded-full bg-accent"
                  style={{ width: `${weeklyGoal.progressPercent}%` }}
                />
              </div>
              <p className="mt-2 text-xs leading-relaxed text-muted">
                {weeklyGoal.achieved
                  ? `Your target is met for the week of ${weeklyGoal.weekStart}.`
                  : `${weeklyGoal.remainingSessions} more session${weeklyGoal.remainingSessions === 1 ? "" : "s"} to reach your target this week.`}
              </p>
            </>
          ) : (
            <p className="mt-1 text-sm leading-relaxed text-muted">
              Track a target you choose. This is not a training recommendation.
            </p>
          )}
          <Link
            href="/settings"
            className="mt-3 inline-flex min-h-6 items-center gap-1.5 text-sm font-semibold text-accent underline-offset-4 hover:underline"
          >
            {weeklyGoal ? "Adjust goal" : "Choose a goal"} <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </section>
      </div>

      <section className="surface-card mt-4 flex flex-wrap items-center justify-between gap-3 p-4 md:px-5">
        <div>
          <p className="eyebrow">Workout data source</p>
          <h2 className="mt-1 font-bold">
            {hevyConnection
              ? hevyConnection.status === "syncing"
                ? "Hevy history is syncing"
                : hevyConnection.username
                  ? `Connected to Hevy · @${hevyConnection.username}`
                  : "Connected to Hevy"
              : "Bring your Hevy workout history"}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {hevyConnection
              ? `${hevyConnection.counts.workout} imported workouts · source logs stay read-only`
              : "Import your own history for RepLab analytics; standalone tracking remains available."}
          </p>
        </div>
        <Link href="/integrations" className={buttonVariants({ variant: "secondary", size: "sm" })}>
          {hevyConnection ? "Manage connection" : "Connect Hevy"}
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </section>

      <InsightsPanel
        insights={insights}
        idPrefix="today-insights"
        title="Your training insights"
        description="Deterministic observations from your completed workouts, each tied to the sessions behind it. Sample sizes and caveats stay visible — never causal, never a readiness score."
      />

      {completedCount > 0 ? (
        <div className="mt-4">
          <Link
            href="/progress"
            className={buttonVariants({ variant: "secondary", size: "sm" })}
          >
            Open full progress analytics <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
      ) : null}

      <p className="mt-6 flex items-center gap-2 text-xs text-muted">
        <Dumbbell aria-hidden="true" className="size-3.5" />
        Units: {user.units} · Timezone: {user.timezone}
      </p>
    </div>
  );
}
