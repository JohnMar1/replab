"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { users } from "@/lib/db/schema";

export interface ProfileFormState {
  error: string | null;
  success: string | null;
}

function isValidTimeZone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

const preferencesSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(80, "Name must be 80 characters or fewer."),
  units: z.enum(["kg", "lb"], { message: "Choose kg or lb." }),
  weeklySessionGoal: z.preprocess(
    (raw) => {
      if (raw === null || raw === undefined || raw === "") return null;
      if (typeof raw === "string") return Number(raw);
      return raw;
    },
    z
      .number()
      .int("Weekly session goal must be a whole number.")
      .min(1, "Weekly session goal must be between 1 and 14.")
      .max(14, "Weekly session goal must be between 1 and 14.")
      .nullable(),
  ),
  timezone: z
    .string()
    .min(1, "Choose a timezone.")
    .max(64)
    .refine(isValidTimeZone, "Choose a valid IANA timezone."),
});

export async function updatePreferencesAction(
  _prev: ProfileFormState,
  formData: FormData,
): Promise<ProfileFormState> {
  const user = await requireUser();
  const parsed = preferencesSchema.safeParse({
    name: formData.get("name"),
    units: formData.get("units"),
    weeklySessionGoal: formData.get("weeklySessionGoal"),
    timezone: formData.get("timezone"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the form and try again.", success: null };
  }

  try {
    await getDb()
      .update(users)
      .set({
        name: parsed.data.name,
        units: parsed.data.units,
        weeklySessionGoal: parsed.data.weeklySessionGoal,
        timezone: parsed.data.timezone,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id));
  } catch {
    return { error: "Unable to save your preferences right now. Please try again.", success: null };
  }

  revalidatePath("/settings");
  revalidatePath("/today");
  revalidatePath("/progress");
  return { error: null, success: "Preferences saved." };
}
