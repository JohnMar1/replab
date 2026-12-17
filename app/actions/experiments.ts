"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import {
  createExperiment,
  setExperimentArchived,
  updateExperiment,
} from "@/lib/experiments/service";

export interface ExperimentFormState {
  error: string | null;
}

export async function saveExperimentAction(
  _prev: ExperimentFormState,
  formData: FormData,
): Promise<ExperimentFormState> {
  const user = await requireUser();
  const experimentId =
    typeof formData.get("experimentId") === "string" ? String(formData.get("experimentId")) : "";

  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("payload") ?? ""));
  } catch {
    return { error: "The experiment details could not be read. Reload the page and try again." };
  }

  const db = getDb();
  const result = experimentId
    ? await updateExperiment(db, user.id, experimentId, raw)
    : await createExperiment(db, user.id, raw);
  if (!result.ok) {
    return { error: result.error };
  }

  revalidatePath("/experiments");
  revalidatePath(`/experiments/${result.experimentId}`);
  redirect(`/experiments/${result.experimentId}?saved=1`);
}

export async function setExperimentArchivedAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const experimentId = formData.get("experimentId");
  if (typeof experimentId !== "string" || !experimentId) return;
  const archived = formData.get("archived") === "true";
  await setExperimentArchived(getDb(), user.id, experimentId, archived);
  revalidatePath("/experiments");
  revalidatePath(`/experiments/${experimentId}`);
}
