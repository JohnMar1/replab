import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { RoutineBuilder } from "@/components/routine-builder";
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
