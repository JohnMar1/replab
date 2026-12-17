import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { SettingsForm } from "@/components/settings-form";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

function availableTimezones(current: string): string[] {
  let zones: string[] = [];
  try {
    zones = Intl.supportedValuesOf("timeZone");
  } catch {
    zones = [];
  }
  return Array.from(new Set(["UTC", current, ...zones])).sort((a, b) => a.localeCompare(b));
}

export default async function SettingsPage() {
  const user = await requireUser();
  const timezones = availableTimezones(user.timezone);

  return (
    <div className="grid animate-fade-rise gap-5">
      <PageHeader
        eyebrow="Settings"
        title="Account & workspace"
        description="Manage your profile, units and timezone. Export and account deletion controls will be added with the privacy milestone."
      />

      <SettingsForm
        user={{ name: user.name, email: user.email, units: user.units, timezone: user.timezone }}
        timezones={timezones}
      />

      <section className="surface-card p-5 md:p-6">
        <h2 className="text-lg font-bold tracking-tight">Health-related context data</h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
          Sleep, energy, nutrition timing, caffeine, stress and soreness are optional context fields.
          Core workout tracking works fully without them. You will be able to review, export and withdraw
          this data independently from your workouts.
        </p>
      </section>
    </div>
  );
}
