"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { startWorkout } from "@/lib/workouts/service";

export async function startWorkoutAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const routineIdRaw = formData.get("routineId");
  const routineId =
    typeof routineIdRaw === "string" && routineIdRaw.trim() ? routineIdRaw.trim() : null;

  const result = await startWorkout(getDb(), user, { routineId });
  if (!result.ok) {
    redirect(`/train?error=${encodeURIComponent(result.error)}`);
  }

  revalidatePath("/today");
  revalidatePath("/train");
  redirect(`/workouts/${result.workoutId}${result.resumed ? "" : "?checkin=1"}`);
}
