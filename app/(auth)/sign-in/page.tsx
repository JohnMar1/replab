import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { getOptionalUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; deleted?: string }>;
}) {
  const user = await getOptionalUser();
  if (user) redirect("/today");
  const { next, deleted } = await searchParams;

  return (
    <section className="surface-card p-6 shadow-[var(--shadow)] sm:p-8">
      <div className="mb-6">
        <p className="eyebrow mb-2">Welcome back</p>
        <h1 className="text-2xl font-extrabold tracking-tight">Sign in to RepLab</h1>
        <p className="mt-1.5 text-sm text-muted">Pick up your routines, logs and comparisons.</p>
      </div>
      {deleted === "1" ? (
        <p
          role="status"
          className="mb-5 rounded-lg border border-accent/35 bg-accent-soft px-3.5 py-3 text-sm leading-relaxed text-accent"
        >
          Your account and all associated data were permanently deleted. You can create a new
          account at any time.
        </p>
      ) : null}
      <AuthForm mode="sign-in" next={next} />
    </section>
  );
}
