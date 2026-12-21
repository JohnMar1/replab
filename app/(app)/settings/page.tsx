import type { Metadata } from "next";
import Link from "next/link";
import {
  CheckCircle2,
  Database,
  Download,
  FileText,
  History,
  ShieldCheck,
  ShieldOff,
  Trash2,
} from "lucide-react";
import {
  grantContextConsentAction,
  withdrawContextConsentAction,
} from "@/app/actions/privacy";
import { DeleteAccountButton } from "@/components/delete-account-button";
import { DeleteCheckInsButton } from "@/components/delete-check-ins-button";
import { ImportPanel } from "@/components/import-panel";
import { PageHeader } from "@/components/page-header";
import { SettingsForm } from "@/components/settings-form";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { CSV_DATASET_LABELS, CSV_DATASETS } from "@/lib/privacy/export";
import { getPrivacyOverview } from "@/lib/privacy/service";
import { formatDateTime } from "@/lib/utils";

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

function privacyMessage(
  privacy: string | undefined,
  count: string | undefined,
): string | null {
  if (privacy === "consent-withdrawn") {
    return "Optional context consent withdrawn. Existing check-ins remain until you delete them.";
  }
  if (privacy === "consent-granted") {
    return "Optional context consent granted. New check-ins can be saved again.";
  }
  if (privacy === "checkins-deleted") {
    const parsed = count ? Number.parseInt(count, 10) : 0;
    const deleted = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    return `Deleted ${deleted} check-in${deleted === 1 ? "" : "s"}. Workouts and routines were kept.`;
  }
  return null;
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ privacy?: string; count?: string }>;
}) {
  const user = await requireUser();
  const query = await searchParams;
  const overview = await getPrivacyOverview(getDb(), user.id);
  const timezones = availableTimezones(user.timezone);
  const consent = overview.optionalContext;
  const message = privacyMessage(query.privacy, query.count);
  const history = consent.history.slice(0, 5);

  return (
    <div className="grid animate-fade-rise gap-5">
      <PageHeader
        eyebrow="Settings"
        title="Account & workspace"
        description="Manage your profile, units, timezone, optional context consent, data export, import and account deletion. Export, import or delete data at any time."
      />

      {message ? (
        <p
          role="status"
          className="flex items-start gap-2 rounded-lg border border-accent/35 bg-accent-soft px-3.5 py-3 text-sm text-accent"
        >
          <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{message}</span>
        </p>
      ) : null}

      <SettingsForm
        user={{
          name: user.name,
          email: user.email,
          units: user.units,
          timezone: user.timezone,
          weeklySessionGoal: user.weeklySessionGoal,
        }}
        timezones={timezones}
      />

      <section className="surface-card flex flex-wrap items-center justify-between gap-3 p-5 md:px-6">
        <div>
          <p className="eyebrow">Read-only data source</p>
          <h2 className="mt-1 text-lg font-bold">Hevy integration</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Connect your own Hevy account, review sync status, or remove imported data without
            deleting RepLab-owned check-ins and context.
          </p>
        </div>
        <Link href="/integrations" className={buttonVariants({ variant: "secondary" })}>
          Manage integrations
        </Link>
      </section>

      <section aria-labelledby="privacy-consent-heading" className="surface-card p-5 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="eyebrow">Privacy</p>
            <h2 id="privacy-consent-heading" className="mt-1 text-lg font-bold tracking-tight">
              Optional context consent
            </h2>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">
              Sleep, energy, nutrition timing, caffeine, stress, soreness and notes are optional.
              Core workout tracking works without them. Consent is recorded when you save a check-in
              and can be withdrawn here.
            </p>
          </div>
          <span
            className={
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold " +
              (consent.active
                ? "border-accent/35 bg-accent-soft text-accent"
                : "border-line bg-surface-2 text-muted")
            }
          >
            {consent.active ? (
              <ShieldCheck aria-hidden="true" className="size-3.5" />
            ) : (
              <ShieldOff aria-hidden="true" className="size-3.5" />
            )}
            {consent.active ? "Consent active" : "Consent withdrawn"}
          </span>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {consent.active ? (
            <form action={withdrawContextConsentAction}>
              <button type="submit" className={buttonVariants({ variant: "secondary", size: "sm" })}>
                <ShieldOff aria-hidden="true" className="size-4" />
                Withdraw consent
              </button>
            </form>
          ) : (
            <form action={grantContextConsentAction}>
              <button type="submit" className={buttonVariants({ variant: "primary", size: "sm" })}>
                <ShieldCheck aria-hidden="true" className="size-4" />
                Grant consent
              </button>
            </form>
          )}
          <span className="text-xs text-muted">
            Consent version {consent.version} · {consent.history.length} recorded decision
            {consent.history.length === 1 ? "" : "s"}
          </span>
        </div>

        {consent.history.length > 0 ? (
          <div className="mt-4 rounded-lg border border-line bg-bg">
            <div className="flex items-center gap-2 border-b border-line px-3.5 py-2.5">
              <History aria-hidden="true" className="size-3.5 text-accent" />
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
                Consent history
              </h3>
            </div>
            <ul className="divide-y divide-line/70">
              {history.map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                >
                  <span className="font-medium">
                    Version {entry.version} · {entry.withdrawnAt ? "Granted, then withdrawn" : "Granted"}
                  </span>
                  <span className="font-mono text-[0.68rem] text-muted">
                    {entry.grantedAt ? formatDateTime(entry.grantedAt, user.timezone) : "Unknown"}
                    {entry.withdrawnAt ? ` → ${formatDateTime(entry.withdrawnAt, user.timezone)}` : ""}
                  </span>
                </li>
              ))}
            </ul>
            {consent.history.length > history.length ? (
              <p className="border-t border-line px-3.5 py-2 text-[0.68rem] text-muted">
                Showing the latest {history.length} of {consent.history.length} entries.
              </p>
            ) : null}
          </div>
        ) : (
          <p className="mt-4 rounded-lg border border-line bg-bg px-3.5 py-3 text-sm text-muted">
            No consent decision has been recorded yet. Saving a check-in records consent; you can
            also grant it here before adding context.
          </p>
        )}
      </section>

      <section aria-labelledby="export-heading" className="surface-card p-5 md:p-6">
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-surface-2 text-accent">
            <Database aria-hidden="true" className="size-4" />
          </span>
          <div>
            <h2 id="export-heading" className="text-lg font-bold tracking-tight">
              Your data & export
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
              Download a portable copy of your own records. Exports use schema version 1, include
              workouts, sets, check-ins, routines, experiments and consent history, and never include
              passwords, session tokens or synthetic demo data.
            </p>
          </div>
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
          {[
            { label: "Workouts", value: overview.workoutCount },
            { label: "Routines", value: overview.routineCount },
            { label: "Check-ins", value: overview.checkInCount },
            { label: "Experiments", value: overview.experimentCount },
          ].map((item) => (
            <div key={item.label} className="rounded-lg border border-line bg-bg px-3 py-2.5">
              <dt className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
                {item.label}
              </dt>
              <dd className="mt-0.5 font-mono text-lg font-bold">{item.value}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-4 flex flex-wrap gap-2">
          <a
            href="/api/export?format=json"
            className={buttonVariants({ variant: "primary", size: "sm" })}
          >
            <Download aria-hidden="true" className="size-4" />
            Full JSON backup
          </a>
          {CSV_DATASETS.map((dataset) => (
            <a
              key={dataset}
              href={`/api/export?format=csv&dataset=${dataset}`}
              className={buttonVariants({ variant: "secondary", size: "sm" })}
            >
              <FileText aria-hidden="true" className="size-4" />
              {CSV_DATASET_LABELS[dataset]} CSV
            </a>
          ))}
        </div>
        <p className="mt-3 text-[0.68rem] leading-relaxed text-muted">
          CSV files open in spreadsheets, including per-session summaries and routine targets. Full
          JSON is the complete record, including nested routine plans, workout sets, exercise facts,
          experiment criteria versions and observation membership.
        </p>
      </section>

      <ImportPanel />

      <section aria-labelledby="delete-context-heading" className="surface-card p-5 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="delete-context-heading" className="text-lg font-bold tracking-tight">
              Delete check-in context
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
              Remove optional context from every workout without deleting the workouts themselves.
              This is separate from withdrawing consent.
            </p>
          </div>
          <DeleteCheckInsButton count={overview.checkInCount} />
        </div>
      </section>

      <section
        aria-labelledby="delete-account-heading"
        className="surface-card border-danger/30 p-5 md:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="eyebrow text-danger">Danger zone</p>
            <h2 id="delete-account-heading" className="mt-1 text-lg font-bold tracking-tight">
              Delete account
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
              Permanently delete your account and all associated workouts, routines, check-ins,
              experiments, consents and sessions. Export your data first if you need a copy.
            </p>
          </div>
          <DeleteAccountButton email={user.email} />
        </div>
        <p className="mt-3 flex items-start gap-2 text-[0.68rem] leading-relaxed text-muted">
          <Trash2 aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-danger" />
          <span>
            Account deletion is immediate and cannot be undone. The synthetic `/demo` dataset is
            fictional, shared by every visitor and not part of your account.
          </span>
        </p>
      </section>

      <p className="text-center text-xs text-muted">
        Need the product overview?{" "}
        <Link href="/demo" className="font-semibold text-accent underline-offset-4 hover:underline">
          Explore the synthetic demo
        </Link>
        .
      </p>
    </div>
  );
}
