"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAuth } from "@/lib/auth";
import { requireUser } from "@/lib/auth/session";
import {
  grantOptionalContextConsent,
  withdrawOptionalContextConsent,
} from "@/lib/context/consent";
import { getDb } from "@/lib/db";
import { deleteAllCheckIns } from "@/lib/privacy/service";

export interface PrivacyFormState {
  error: string | null;
}

const initialState: PrivacyFormState = { error: null };

export async function withdrawContextConsentAction(): Promise<void> {
  const user = await requireUser();
  await withdrawOptionalContextConsent(getDb(), user.id);
  revalidatePath("/settings");
  redirect("/settings?privacy=consent-withdrawn");
}

export async function grantContextConsentAction(): Promise<void> {
  const user = await requireUser();
  await grantOptionalContextConsent(getDb(), user.id);
  revalidatePath("/settings");
  redirect("/settings?privacy=consent-granted");
}

export async function deleteAllCheckInsAction(
  _prev: PrivacyFormState,
  formData: FormData,
): Promise<PrivacyFormState> {
  const user = await requireUser();
  if (formData.get("confirm") !== "on") {
    return { error: "Confirm that you want to delete all check-in context data." };
  }

  let deleted = 0;
  try {
    deleted = await deleteAllCheckIns(getDb(), user.id);
  } catch {
    return { error: "Unable to delete check-in data right now. Please try again." };
  }

  revalidatePath("/settings");
  revalidatePath("/today");
  revalidatePath("/history");
  revalidatePath("/progress");
  redirect(`/settings?privacy=checkins-deleted&count=${deleted}`);
}

const deleteAccountSchema = z.object({
  password: z
    .string({ message: "Enter your password to delete your account." })
    .min(1, "Enter your password to delete your account.")
    .max(128, "Password is too long."),
  confirmation: z
    .string()
    .trim()
    .transform((value) => value.toUpperCase())
    .refine((value) => value === "DELETE", "Type DELETE to confirm account deletion."),
});

function deleteErrorMessage(error: unknown): string {
  if (error && typeof error === "object") {
    const record = error as { message?: unknown; body?: { message?: unknown } };
    const message =
      typeof record.body?.message === "string"
        ? record.body.message
        : typeof record.message === "string"
          ? record.message
          : null;
    if (message && /invalid password/i.test(message)) {
      return "That password is not correct. Your account was not deleted.";
    }
    if (message && /session/i.test(message)) {
      return "Your session needs refreshing. Sign in again, then delete your account.";
    }
    if (message && message.length <= 160) return message;
  }
  return "Unable to delete your account right now. Please try again.";
}

export async function deleteAccountAction(
  _prev: PrivacyFormState,
  formData: FormData,
): Promise<PrivacyFormState> {
  await requireUser();
  const parsed = deleteAccountSchema.safeParse({
    password: formData.get("password"),
    confirmation: formData.get("confirmation"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? initialState.error };
  }

  try {
    await getAuth().api.deleteUser({
      body: { password: parsed.data.password },
      headers: await headers(),
    });
  } catch (error) {
    return { error: deleteErrorMessage(error) };
  }

  // The user row is gone; clear cached account views before sending the visitor
  // to the sign-in page with an explicit deletion notice.
  revalidatePath("/", "layout");
  redirect("/sign-in?deleted=1");
}
