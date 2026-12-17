"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "@/lib/auth";
import { safeNextPath } from "@/lib/auth/session";
import { signInSchema, signUpSchema } from "@/lib/validation/auth";

export interface AuthFormState {
  error: string | null;
}

function firstIssue(issues: { message: string }[]): string {
  return issues[0]?.message ?? "Check the form and try again.";
}

function authErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === "object") {
    const record = error as { message?: unknown; body?: { message?: unknown } };
    const message =
      typeof record.body?.message === "string"
        ? record.body.message
        : typeof record.message === "string"
          ? record.message
          : null;
    if (!message) return fallback;
    if (/already exists/i.test(message)) return "An account with this email already exists. Sign in instead.";
    if (/invalid email or password/i.test(message)) return "Invalid email or password.";
    if (message.length <= 160) return message;
  }
  return fallback;
}

export async function signUpAction(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const parsed = signUpSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { error: firstIssue(parsed.error.issues) };

  try {
    await getAuth().api.signUpEmail({
      body: parsed.data,
      headers: await headers(),
    });
  } catch (error) {
    return { error: authErrorMessage(error, "Unable to create your account. Please try again.") };
  }
  redirect("/today");
}

export async function signInAction(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    next: formData.get("next") ?? undefined,
  });
  if (!parsed.success) return { error: firstIssue(parsed.error.issues) };

  try {
    await getAuth().api.signInEmail({
      body: { email: parsed.data.email, password: parsed.data.password },
      headers: await headers(),
    });
  } catch (error) {
    return { error: authErrorMessage(error, "Unable to sign in. Please try again.") };
  }
  redirect(safeNextPath(parsed.data.next));
}

export async function signOutAction(): Promise<void> {
  try {
    await getAuth().api.signOut({ headers: await headers() });
  } catch {
    // Even if the session already expired, send the visitor to the landing page.
  }
  redirect("/");
}
