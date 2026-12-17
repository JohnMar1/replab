"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { archiveCustomExercise, createCustomExercise } from "@/lib/exercises/repository";
import { customExerciseSchema } from "@/lib/validation/exercises";

export interface ExerciseFormState {
  error: string | null;
  success: string | null;
}

export async function createCustomExerciseAction(
  _prev: ExerciseFormState,
  formData: FormData,
): Promise<ExerciseFormState> {
  const user = await requireUser();
  const parsed = customExerciseSchema.safeParse({
    name: formData.get("name") ?? "",
    equipment: formData.get("equipment") ?? "",
    metric: formData.get("metric") ?? "",
    convention: formData.get("convention") ?? "",
    primaryMuscles: formData
      .getAll("primaryMuscles")
      .map(String)
      .filter(Boolean),
    instructions: formData.get("instructions") ?? "",
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the form and try again.", success: null };
  }

  try {
    await createCustomExercise(getDb(), user.id, {
      name: parsed.data.name,
      equipment: parsed.data.equipment,
      metric: parsed.data.metric,
      convention: parsed.data.convention,
      primaryMuscles: parsed.data.primaryMuscles,
      instructions: parsed.data.instructions,
    });
  } catch {
    return { error: "Unable to save the exercise right now. Please try again.", success: null };
  }

  revalidatePath("/exercises");
  revalidatePath("/train");
  return { error: null, success: `Added "${parsed.data.name}" to your exercises.` };
}

export async function archiveCustomExerciseAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const exerciseId = formData.get("exerciseId");
  if (typeof exerciseId !== "string" || !exerciseId) return;
  await archiveCustomExercise(getDb(), user.id, exerciseId);
  revalidatePath("/exercises");
  revalidatePath("/train");
}
