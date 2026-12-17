import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { getOptionalUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Create account" };
export const dynamic = "force-dynamic";

export default async function SignUpPage() {
  const user = await getOptionalUser();
  if (user) redirect("/today");

  return (
    <section className="surface-card p-6 shadow-[var(--shadow)] sm:p-8">
      <div className="mb-6">
        <p className="eyebrow mb-2">Start tracking</p>
        <h1 className="text-2xl font-extrabold tracking-tight">Create your account</h1>
        <p className="mt-1.5 text-sm text-muted">
          Log workouts immediately. Context tracking is optional and yours to control.
        </p>
      </div>
      <AuthForm mode="sign-up" />
    </section>
  );
}
