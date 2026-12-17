import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { RoutineBuilder } from "@/components/routine-builder";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { listAccessibleExercises } from "@/lib/exercises/repository";

export const metadata: Metadata = { title: "New routine" };
export const dynamic = "force-dynamic";

export default async function NewRoutinePage() {
  const user = await requireUser();
  const exercises = await listAccessibleExercises(getDb(), user.id);

  return (
    <div className="animate-fade-rise">
      <PageHeader
        eyebrow="Routine builder"
        title="New routine"
        description="Order exercises, choose working sets and target rep ranges, and optionally set planned load, RPE and rest."
      />
      <RoutineBuilder
        units={user.units}
        exercises={exercises.map((exercise) => ({
          id: exercise.id,
          name: exercise.name,
          equipment: exercise.equipment,
          builtIn: exercise.builtIn,
        }))}
      />
    </div>
  );
}
