"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import {
  createRoutine,
  duplicateRoutine,
  RoutineValidationError,
  setRoutineArchived,
  updateRoutine,
  type RoutineWriteInput,
} from "@/lib/routines/service";
import { toKg } from "@/lib/utils";
import { routineInputSchema } from "@/lib/validation/routines";

export interface RoutineFormState {
  error: string | null;
}

function roundKg(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export async function saveRoutineAction(
  _prev: RoutineFormState,
  formData: FormData,
): Promise<RoutineFormState> {
  const user = await requireUser();
  const routineId = typeof formData.get("routineId") === "string" ? String(formData.get("routineId")) : "";

  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("payload") ?? ""));
  } catch {
    return { error: "The routine could not be read. Reload the page and try again." };
  }

  const parsed = routineInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the routine and try again." };
  }

  // The builder collects one target per exercise; expand it into individual set rows
  // and convert the displayed load from the user's unit into canonical kilograms.
  const write: RoutineWriteInput = {
    title: parsed.data.title,
    description: parsed.data.description,
    folder: parsed.data.folder,
    exercises: parsed.data.exercises.map((item) => ({
      exerciseId: item.exerciseId,
      restSeconds: item.restSeconds,
      notes: null,
      targets: Array.from({ length: item.sets }, () => ({
        setType: "normal" as const,
        targetRepsMin: item.minReps,
        targetRepsMax: item.maxReps,
        targetLoadKg: item.load === null ? null : roundKg(toKg(item.load, user.units)),
        targetRpe: item.rpe,
        targetDurationSeconds: null,
        targetDistanceM: null,
      })),
    })),
  };

  let savedId = routineId;
  try {
    if (routineId) {
      const ok = await updateRoutine(getDb(), user.id, routineId, write);
      if (!ok) return { error: "That routine no longer exists or is archived." };
    } else {
      savedId = await createRoutine(getDb(), user.id, write);
    }
  } catch (error) {
    if (error instanceof RoutineValidationError) return { error: error.message };
    return { error: "Unable to save the routine right now. Please try again." };
  }

  revalidatePath("/train");
  redirect(savedId ? `/train?saved=${encodeURIComponent(savedId)}` : "/train");
}

export async function duplicateRoutineAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const routineId = formData.get("routineId");
  if (typeof routineId !== "string" || !routineId) return;
  await duplicateRoutine(getDb(), user.id, routineId);
  revalidatePath("/train");
}

export async function setRoutineArchivedAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const routineId = formData.get("routineId");
  if (typeof routineId !== "string" || !routineId) return;
  const archived = formData.get("archived") === "true";
  await setRoutineArchived(getDb(), user.id, routineId, archived);
  revalidatePath("/train");
}
