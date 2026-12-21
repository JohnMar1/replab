import type { Metadata } from "next";
import Link from "next/link";
import { and, eq } from "drizzle-orm";
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  CircleAlert,
  Copy,
  Dumbbell,
  Pencil,
  Play,
  Plus,
} from "lucide-react";
import { duplicateRoutineAction, setRoutineArchivedAction } from "@/app/actions/routines";
import { startWorkoutAction } from "@/app/actions/workouts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { workouts } from "@/lib/db/schema";
import { listRoutines, type RoutineSummary } from "@/lib/routines/service";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Train" };
export const dynamic = "force-dynamic";

function repSummary(item: RoutineSummary["exercises"][number]): string {
  if (item.minReps === null && item.maxReps === null) return `${item.sets} sets`;
  if (item.minReps === item.maxReps) return `${item.sets} × ${item.minReps}`;
  return `${item.sets} × ${item.minReps ?? "?"}–${item.maxReps ?? "?"}`;
}

function RoutineCard({ routine, archived = false }: { routine: RoutineSummary; archived?: boolean }) {
  return (
    <article className="surface-card flex flex-col p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-bold tracking-tight">{routine.title}</h3>
            {routine.folder ? (
              <span className="rounded-full border border-line bg-bg px-2 py-0.5 text-[0.68rem] font-semibold text-muted">
                {routine.folder}
              </span>
            ) : null}
            {routine.sourceIntegrationId ? (
              <span className="rounded-full border border-accent/35 bg-accent-soft px-2 py-0.5 text-[0.68rem] font-semibold text-accent">
                Hevy · read-only
              </span>
            ) : null}
          </div>
          {routine.description ? (
            <p className="mt-1.5 text-sm leading-relaxed text-muted">{routine.description}</p>
          ) : null}
        </div>
        <span className="shrink-0 font-mono text-xs text-muted">
          {routine.exerciseCount} ex · {routine.totalSets} sets
        </span>
      </div>

      <ul className="mt-4 grid gap-1.5 border-t border-line pt-4">
        {routine.exercises.map((item, index) => (
          <li key={`${routine.id}-${item.exerciseId}-${index}`} className="flex items-baseline justify-between gap-3 text-sm">
            <span className="font-medium">{item.name}</span>
            <span className="shrink-0 font-mono text-xs text-muted">{repSummary(item)}</span>
          </li>
        ))}
      </ul>

      <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4">
        {archived ? (
          <form action={setRoutineArchivedAction}>
            <input type="hidden" name="routineId" value={routine.id} />
            <input type="hidden" name="archived" value="false" />
            <Button type="submit" variant="secondary" size="sm">
              <ArchiveRestore aria-hidden="true" className="size-4" />
              Restore
            </Button>
          </form>
        ) : routine.sourceIntegrationId ? (
          <>
            <form action={startWorkoutAction}>
              <input type="hidden" name="routineId" value={routine.id} />
              <Button type="submit" variant="primary" size="sm">
                <Play aria-hidden="true" className="size-4" />
                Start workout
              </Button>
            </form>
            <Link
              href={`/routines/${routine.id}`}
              className={buttonVariants({ variant: "secondary", size: "sm" })}
            >
              View plan
            </Link>
            <form action={duplicateRoutineAction}>
              <input type="hidden" name="routineId" value={routine.id} />
              <Button type="submit" variant="secondary" size="sm">
                <Copy aria-hidden="true" className="size-4" />
                Make RepLab copy
              </Button>
            </form>
          </>
        ) : (
          <>
            <form action={startWorkoutAction}>
              <input type="hidden" name="routineId" value={routine.id} />
              <Button type="submit" variant="primary" size="sm">
                <Play aria-hidden="true" className="size-4" />
                Start workout
              </Button>
            </form>
            <Link
              href={`/routines/${routine.id}`}
              aria-label={`Edit ${routine.title} routine`}
              className={buttonVariants({ variant: "secondary", size: "sm" })}
            >
              <Pencil aria-hidden="true" className="size-4" />
              Edit
            </Link>
            <form action={duplicateRoutineAction}>
              <input type="hidden" name="routineId" value={routine.id} />
              <Button
                type="submit"
                variant="secondary"
                size="sm"
                aria-label={`Duplicate ${routine.title} routine`}
              >
                <Copy aria-hidden="true" className="size-4" />
                Duplicate
              </Button>
            </form>
            <form action={setRoutineArchivedAction}>
              <input type="hidden" name="routineId" value={routine.id} />
              <input type="hidden" name="archived" value="true" />
              <Button type="submit" variant="ghost" size="sm">
                <Archive aria-hidden="true" className="size-4" />
                Archive
              </Button>
            </form>
          </>
        )}
        <span className="ml-auto font-mono text-[0.68rem] text-muted">
          Updated {formatDate(routine.updatedAt, "UTC")}
        </span>
      </div>
    </article>
  );
}

export default async function TrainPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const user = await requireUser();
  const { saved, error } = await searchParams;
  const db = getDb();
  const [active, archived, [activeWorkout]] = await Promise.all([
    listRoutines(db, user.id),
    listRoutines(db, user.id, { archived: true }),
    db
      .select({ id: workouts.id, title: workouts.title })
      .from(workouts)
      .where(and(eq(workouts.userId, user.id), eq(workouts.status, "active")))
      .limit(1),
  ]);

  return (
    <div className="animate-fade-rise">
      <PageHeader
        eyebrow="Train"
        title="Routines"
        description="Plan your sessions, then start one when you are ready. Routine edits never change past workouts."
        actions={
          <>
            <Link href="/exercises" className={buttonVariants({ variant: "secondary" })}>
              <BookOpen aria-hidden="true" className="size-4" />
              Exercise library
            </Link>
            <form action={startWorkoutAction}>
              <Button type="submit" variant="secondary">
                <Play aria-hidden="true" className="size-4" />
                Start empty session
              </Button>
            </form>
            <Link href="/routines/new" className={buttonVariants({ variant: "primary" })}>
              <Plus aria-hidden="true" className="size-4" />
              New routine
            </Link>
          </>
        }
      />

      {saved ? (
        <p role="status" className="mb-5 rounded-lg border border-accent/35 bg-accent-soft px-3.5 py-2.5 text-sm text-accent">
          Routine saved.
        </p>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="mb-5 flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-3 text-sm text-danger"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}

      {activeWorkout ? (
        <section className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/35 bg-accent-soft px-4 py-3.5">
          <div className="min-w-0">
            <p className="eyebrow">Workout in progress</p>
            <h2 className="mt-0.5 text-base font-bold tracking-tight">{activeWorkout.title}</h2>
            <p className="mt-0.5 text-xs text-muted">
              Starting a routine or empty session now resumes this draft instead of creating a duplicate.
            </p>
          </div>
          <Link
            href={`/workouts/${activeWorkout.id}`}
            className={buttonVariants({ variant: "primary", size: "sm" })}
          >
            Resume workout
          </Link>
        </section>
      ) : null}

      {active.length === 0 ? (
        <EmptyState
          icon={<Dumbbell aria-hidden="true" className="size-5" />}
          title="No routines yet"
          description="Build your first routine with the exercises you train most. You can add exercises, set rep ranges and rest times, and reorder them at any time."
          action={
            <Link href="/routines/new" className={buttonVariants({ variant: "primary" })}>
              <Plus aria-hidden="true" className="size-4" />
              Build your first routine
            </Link>
          }
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {active.map((routine) => (
            <RoutineCard key={routine.id} routine={routine} />
          ))}
        </div>
      )}

      {archived.length > 0 ? (
        <details className="surface-card mt-8 p-4 md:p-5">
          <summary className="cursor-pointer text-sm font-bold">
            Archived routines <span className="font-mono text-xs font-normal text-muted">({archived.length})</span>
          </summary>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            {archived.map((routine) => (
              <RoutineCard key={routine.id} routine={routine} archived />
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}
