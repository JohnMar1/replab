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
    <section className="surface-card p-6 shadow-[var(--shadow)] sm:rounded-[1.5rem] sm:p-8">
      <div className="mb-6">
        <p className="eyebrow mb-2.5">Start tracking</p>
        <h2 className="text-2xl font-extrabold tracking-[-0.035em]">Create your account</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Log workouts immediately. Context tracking is optional and yours to control.
        </p>
      </div>
      <AuthForm mode="sign-up" />
    </section>
  );
}
