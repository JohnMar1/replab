import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ActiveWorkout, type ExercisePickerOption } from "@/components/active-workout";
import { requireUser } from "@/lib/auth/session";
import { getWorkoutCheckIn } from "@/lib/context/check-ins";
import { getDb } from "@/lib/db";
import { listAccessibleExercises } from "@/lib/exercises/repository";
import type { Units } from "@/lib/types";
import { getWorkoutDetail } from "@/lib/workouts/service";

export const metadata: Metadata = { title: "Edit workout" };
export const dynamic = "force-dynamic";

export default async function EditWorkoutPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const db = getDb();
  const workout = await getWorkoutDetail(db, user.id, id);
  if (!workout) notFound();
  if (workout.status !== "completed") redirect(`/workouts/${workout.id}`);

  const [accessible, checkIn] = await Promise.all([
    listAccessibleExercises(db, user.id),
    getWorkoutCheckIn(db, user.id, workout.id),
  ]);
  const exerciseOptions: ExercisePickerOption[] = accessible.map((exercise) => ({
    id: exercise.id,
    name: exercise.name,
    equipment: exercise.equipment,
    metric: exercise.metric,
    convention: exercise.convention,
    builtIn: exercise.builtIn,
  }));

  return (
    <ActiveWorkout
      key={`edit-${workout.id}-${workout.version}`}
      mode="edit"
      workout={workout}
      initialCheckIn={checkIn}
      units={user.units as Units}
      exerciseOptions={exerciseOptions}
    />
  );
}
