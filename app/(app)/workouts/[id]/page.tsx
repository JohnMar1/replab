import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowRight,
  Ban,
  CheckCircle2,
  Circle,
  ClipboardList,
  Timer,
  TriangleAlert,
} from "lucide-react";
import { ActiveWorkout, type ExercisePickerOption } from "@/components/active-workout";
import { CheckInControl } from "@/components/check-in-control";
import { CheckInSummary } from "@/components/check-in-summary";
import { DeleteWorkoutButton } from "@/components/delete-workout-button";
import { PageHeader } from "@/components/page-header";
import { PreviousSessionComparison } from "@/components/previous-session-comparison";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { compareWorkoutWithPrevious } from "@/lib/analytics/comparison";
import { previousExerciseReferences } from "@/lib/analytics/reference";
import { loadAnalyticsWorkouts } from "@/lib/analytics/repository";
import { getWorkoutCheckIn } from "@/lib/context/check-ins";
import { getDb } from "@/lib/db";
import { listAccessibleExercises } from "@/lib/exercises/repository";
import type { Units } from "@/lib/types";
import { formatDateTime } from "@/lib/utils";
import { formatSeconds, formatSetResult } from "@/lib/workouts/format";
import { conventionLabels, metricLabels, setTypeLabels } from "@/lib/workouts/metrics";
import { getWorkoutDetail, type WorkoutDetail } from "@/lib/workouts/service";

export const metadata: Metadata = { title: "Workout" };
export const dynamic = "force-dynamic";

function hasResult(set: WorkoutDetail["exercises"][number]["sets"][number]): boolean {
  return (
    set.actualLoadKg !== null ||
    set.actualReps !== null ||
    set.actualRpe !== null ||
    set.durationSeconds !== null ||
    set.distanceM !== null
  );
}

function WorkoutLogSummary({ workout, units }: { workout: WorkoutDetail; units: Units }) {
  if (workout.exercises.length === 0) {
    return (
      <p className="surface-card p-5 text-sm text-muted">
        No exercises were recorded in this session.
      </p>
    );
  }
  return (
    <div className="grid gap-4">
      {workout.exercises.map((exercise) => {
        const convention = conventionLabels[exercise.snapshot.convention as keyof typeof conventionLabels];
        return (
          <section key={exercise.id} className="surface-card p-4 md:p-5">
            <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-3">
              <div className="min-w-0">
                <h3 className="text-base font-bold tracking-tight">{exercise.snapshot.name}</h3>
                <p className="mt-0.5 text-xs text-muted">
                  {exercise.snapshot.equipment} ·{" "}
                  {metricLabels[exercise.snapshot.metric] ?? exercise.snapshot.metric}
                  {convention ? ` · ${convention}` : ""}
                </p>
              </div>
              <span className="font-mono text-xs text-muted">
                {exercise.sets.filter((set) => set.completedAt !== null).length}/{exercise.sets.length}{" "}
                sets complete
              </span>
            </header>

            {exercise.notes ? (
              <p className="mt-3 text-sm text-muted">Note: {exercise.notes}</p>
            ) : null}

            <ol className="mt-3 grid gap-1.5">
              {exercise.sets.map((set, index) => {
                const completed = set.completedAt !== null;
                const recorded = hasResult(set);
                return (
                  <li
                    key={set.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line bg-bg px-3 py-2.5 text-sm"
                  >
                    <span className="grid size-7 shrink-0 place-items-center rounded-md border border-line bg-surface-2 font-mono text-xs font-bold text-muted">
                      {index + 1}
                    </span>
                    <span className="rounded-full border border-line px-2 py-0.5 text-[0.66rem] font-semibold text-muted">
                      {setTypeLabels[set.setType]}
                    </span>
                    <span className="min-w-0 flex-1 font-mono text-xs sm:text-sm">
                      {completed
                        ? formatSetResult(set, exercise.snapshot, units)
                        : recorded
                          ? `${formatSetResult(set, exercise.snapshot, units)} · not completed`
                          : "Not completed"}
                    </span>
                    {completed ? (
                      <span className="flex items-center gap-1 text-xs font-semibold text-accent">
                        <CheckCircle2 aria-hidden="true" className="size-3.5" />
                        Complete
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-xs text-muted">
                        <Circle aria-hidden="true" className="size-3.5" />
                        Draft
                      </span>
                    )}
                    {set.note ? (
                      <span className="basis-full pl-10 text-xs text-muted">Note: {set.note}</span>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}

export default async function WorkoutPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ checkin?: string; finished?: string; abandoned?: string; edited?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const query = await searchParams;
  const db = getDb();

  const workout = await getWorkoutDetail(db, user.id, id);
  if (!workout) notFound();

  const units = user.units as Units;
  const checkIn = await getWorkoutCheckIn(db, user.id, workout.id);

  if (workout.status === "active") {
    const [accessible, analyticsWorkouts] = await Promise.all([
      listAccessibleExercises(db, user.id),
      loadAnalyticsWorkouts(db, user.id),
    ]);
    const exerciseOptions: ExercisePickerOption[] = accessible.map((exercise) => ({
      id: exercise.id,
      name: exercise.name,
      equipment: exercise.equipment,
      metric: exercise.metric,
      convention: exercise.convention,
      builtIn: exercise.builtIn,
    }));
    const previousReferences = previousExerciseReferences(analyticsWorkouts, {
      before: workout.startAt,
      excludeWorkoutId: workout.id,
    });

    return (
      <ActiveWorkout
        key={workout.id}
        workout={workout}
        initialCheckIn={checkIn}
        units={units}
        exerciseOptions={exerciseOptions}
        autoOpenCheckIn={query.checkin === "1"}
        previousReferences={previousReferences}
      />
    );
  }

  if (workout.status === "abandoned") {
    return (
      <div className="animate-fade-rise">
        {query.abandoned === "1" ? (
          <p
            role="status"
            className="mb-5 flex items-start gap-2 rounded-lg border border-warn/40 bg-warn/10 px-3.5 py-3 text-sm text-warn"
          >
            <Ban aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>Workout abandoned. It is kept in your account but excluded from analytics.</span>
          </p>
        ) : null}

        <PageHeader
          eyebrow="Abandoned workout"
          title={workout.title}
          description={`Started ${formatDateTime(workout.startAt, workout.timezone)}. Abandoned sessions cannot be logged into, finished, or used in performance analytics.`}
          actions={
            <Link href="/train" className={buttonVariants({ variant: "primary" })}>
              Back to routines <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          }
        />

        <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-warn/35 bg-warn/10 px-4 py-3.5 text-sm text-warn">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <p>
            This session was abandoned and is not counted toward completed workouts, personal records,
            or any analytics.
          </p>
        </div>

        <WorkoutLogSummary workout={workout} units={units} />
      </div>
    );
  }

  const completedSets = workout.exercises.reduce(
    (sum, exercise) => sum + exercise.sets.filter((set) => set.completedAt !== null).length,
    0,
  );
  const totalSets = workout.exercises.reduce((sum, exercise) => sum + exercise.sets.length, 0);
  const durationSeconds = workout.endAt
    ? Math.max(0, Math.round((new Date(workout.endAt).getTime() - new Date(workout.startAt).getTime()) / 1000))
    : 0;

  const analyticsWorkouts = await loadAnalyticsWorkouts(db, user.id);
  const comparisons = compareWorkoutWithPrevious(analyticsWorkouts, workout.id);

  return (
    <div className="animate-fade-rise">
      {query.finished === "1" ? (
        <p
          role="status"
          className="mb-5 flex items-start gap-2 rounded-lg border border-accent/35 bg-accent-soft px-3.5 py-3 text-sm text-accent"
        >
          <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>Workout finished and saved to your history.</span>
        </p>
      ) : null}
      {query.edited === "1" ? (
        <p
          role="status"
          className="mb-5 flex items-start gap-2 rounded-lg border border-accent/35 bg-accent-soft px-3.5 py-3 text-sm text-accent"
        >
          <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>Changes saved. Personal records and analytics now use the updated values.</span>
        </p>
      ) : null}

      <PageHeader
        eyebrow={workout.sourceIntegrationId ? "Hevy · imported workout" : "Completed workout"}
        title={workout.title}
        description={`Started ${formatDateTime(workout.startAt, workout.timezone)}${
          workout.endAt ? ` · Finished ${formatDateTime(workout.endAt, workout.timezone)}` : ""
        }${workout.planSnapshot?.routineTitle ? ` · Planned from “${workout.planSnapshot.routineTitle}”` : ""}`}
        actions={
          <>
            <CheckInControl workoutId={workout.id} initialCheckIn={checkIn} />
            {!workout.sourceIntegrationId ? (
              <Link href={`/workouts/${workout.id}/edit`} className={buttonVariants({ variant: "secondary" })}>
                Edit workout
              </Link>
            ) : null}
            <Link href="/train" className={buttonVariants({ variant: "primary" })}>
              Back to routines <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </>
        }
      />

      {workout.sourceIntegrationId ? (
        <p className="mb-5 rounded-xl border border-accent/35 bg-accent-soft px-4 py-3 text-sm text-accent">
          The workout log is synced read-only from Hevy. RepLab check-ins and context are yours to add or edit here.
        </p>
      ) : null}

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="surface-card p-4">
          <p className="eyebrow">Sets complete</p>
          <p className="mt-1.5 font-mono text-2xl font-bold">
            {completedSets}
            <span className="text-sm font-normal text-muted">/{totalSets}</span>
          </p>
        </div>
        <div className="surface-card p-4">
          <p className="eyebrow">Exercises</p>
          <p className="mt-1.5 font-mono text-2xl font-bold">{workout.exercises.length}</p>
        </div>
        <div className="surface-card p-4">
          <p className="eyebrow flex items-center gap-1.5">
            <Timer aria-hidden="true" className="size-3.5" /> Duration
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold">{formatSeconds(durationSeconds)}</p>
        </div>
        <div className="surface-card p-4">
          <p className="eyebrow flex items-center gap-1.5">
            <ClipboardList aria-hidden="true" className="size-3.5" /> Check-in
          </p>
          <p className="mt-1.5 text-sm font-bold">
            {checkIn ? (checkIn.retrospective ? "Recorded later" : "Recorded") : "Not recorded"}
          </p>
        </div>
      </div>

      <section className="surface-card mb-5 p-4 md:p-5">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="eyebrow">Optional context</p>
            <h2 className="mt-1 text-lg font-bold tracking-tight">Pre-workout check-in</h2>
            <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted">
              Sleep, energy, meal timing, caffeine and how you felt. Everything is optional and can be
              edited or deleted; unknown fields stay unknown.
            </p>
          </div>
        </div>
        {checkIn ? (
          <CheckInSummary checkIn={checkIn} />
        ) : (
          <p className="text-sm text-muted">
            No check-in was recorded for this workout. You can add one now — late entries are marked as
            retrospective.
          </p>
        )}
      </section>

      <PreviousSessionComparison comparisons={comparisons} units={units} />

      <WorkoutLogSummary workout={workout} units={units} />

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
        <Link href="/history" className={buttonVariants({ variant: "ghost", size: "sm" })}>
          Back to history
        </Link>
        {!workout.sourceIntegrationId ? (
          <DeleteWorkoutButton workoutId={workout.id} title={workout.title} />
        ) : null}
      </div>
    </div>
  );
}
