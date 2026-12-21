import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Copy, Play } from "lucide-react";
import { duplicateRoutineAction } from "@/app/actions/routines";
import { startWorkoutAction } from "@/app/actions/workouts";
import { PageHeader } from "@/components/page-header";
import { RoutineBuilder } from "@/components/routine-builder";
import { Button, buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { listAccessibleExercises } from "@/lib/exercises/repository";
import { getRoutineDetail } from "@/lib/routines/service";
import { fromKg } from "@/lib/utils";

export const metadata: Metadata = { title: "Edit routine" };
export const dynamic = "force-dynamic";

function displayLoad(kg: number | null, units: "kg" | "lb"): number | null {
  if (kg === null) return null;
  return Math.round(fromKg(kg, units) * 100) / 100;
}

export default async function EditRoutinePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const db = getDb();
  const routine = await getRoutineDetail(db, user.id, id);
  if (!routine) notFound();
  if (routine.archivedAt) redirect("/train");

  if (routine.sourceIntegrationId) {
    return (
      <div className="animate-fade-rise">
        <PageHeader
          eyebrow="Hevy · read-only routine"
          title={routine.title}
          description="This plan is synced from Hevy and cannot be changed in RepLab. You can start a session from it or make a RepLab-owned copy."
          actions={
            <>
              <form action={startWorkoutAction}>
                <input type="hidden" name="routineId" value={routine.id} />
                <Button type="submit" variant="primary">
                  <Play aria-hidden="true" className="size-4" />
                  Start workout
                </Button>
              </form>
              <form action={duplicateRoutineAction}>
                <input type="hidden" name="routineId" value={routine.id} />
                <Button type="submit" variant="secondary">
                  <Copy aria-hidden="true" className="size-4" />
                  Make RepLab copy
                </Button>
              </form>
              <Link href="/train" className={buttonVariants({ variant: "ghost" })}>
                Back to routines
              </Link>
            </>
          }
        />
        <div className="grid gap-3">
          {routine.exercises.map((exercise) => (
            <section key={exercise.id} className="surface-card p-4 md:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-bold">{exercise.snapshot.name}</h2>
                <span className="text-xs text-muted">
                  {exercise.restSeconds ? `${exercise.restSeconds}s rest` : "Rest not set"}
                </span>
              </div>
              <ul className="mt-3 flex flex-wrap gap-2">
                {exercise.sets.map((set) => (
                  <li
                    key={set.id}
                    className="rounded-lg border border-line bg-bg px-3 py-2 text-sm"
                  >
                    {set.targetLoadKg !== null
                      ? `${Math.round(fromKg(set.targetLoadKg, user.units) * 10) / 10} ${user.units} · `
                      : ""}
                    {set.targetRepsMin === null
                      ? "reps not set"
                      : set.targetRepsMin === set.targetRepsMax
                        ? `${set.targetRepsMin} reps`
                        : `${set.targetRepsMin}–${set.targetRepsMax ?? "?"} reps`}
                  </li>
                ))}
                {exercise.sets.length === 0 ? (
                  <li className="text-sm text-muted">No set targets supplied by Hevy.</li>
                ) : null}
              </ul>
            </section>
          ))}
          {routine.exercises.length === 0 ? (
            <p className="surface-card p-4 text-sm text-muted">
              Hevy did not return any exercises for this routine.
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  const exercises = await listAccessibleExercises(db, user.id);

  return (
    <div className="animate-fade-rise">
      <PageHeader
        eyebrow="Routine builder"
        title="Edit routine"
        description="Changes apply to future sessions only. Completed workouts keep their recorded plan and sets."
      />
      <RoutineBuilder
        units={user.units}
        exercises={exercises.map((exercise) => ({
          id: exercise.id,
          name: exercise.name,
          equipment: exercise.equipment,
          builtIn: exercise.builtIn,
        }))}
        initial={{
          id: routine.id,
          title: routine.title,
          description: routine.description ?? "",
          folder: routine.folder ?? "",
          exercises: routine.exercises.map((item) => {
            const first = item.sets[0];
            return {
              exerciseId: item.exerciseId,
              sets: item.sets.length,
              minReps: first?.targetRepsMin ?? 8,
              maxReps: first?.targetRepsMax ?? 12,
              load: displayLoad(first?.targetLoadKg ?? null, user.units),
              rpe: first?.targetRpe ?? null,
              restSeconds: item.restSeconds,
            };
          }),
        }}
      />
    </div>
  );
}
