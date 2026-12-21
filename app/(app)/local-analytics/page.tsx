import type { Metadata } from "next";
import { readFile } from "node:fs/promises";
import path from "node:path";
import Link from "next/link";
import { headers } from "next/headers";
import { PageHeader } from "@/components/page-header";
import { MultisourceDashboard } from "@/components/multisource-dashboard";
import { buttonVariants } from "@/components/ui/button";
import { parseMultisourceDataset, buildDailyTimeline } from "@/lib/analytics/multisource";
import {
  isE2eSyntheticDatasetAllowed,
  isLocalAnalyticsRequestAllowed,
} from "@/lib/analytics/local-access";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Multisource analytics" };
export const dynamic = "force-dynamic";

const PRIVATE_DATA_PATH = process.env.REPLAB_LOCAL_DATASET_PATH
  ? path.resolve(process.env.REPLAB_LOCAL_DATASET_PATH)
  : path.join(process.cwd(), "data", "local", "replab-locked-in-2026.json");
const E2E_FIXTURE_PATH = path.join(process.cwd(), "fixtures", "multisource-sample.json");

export default async function LocalAnalyticsPage() {
  await requireUser();
  const hostHeader = (await headers()).get("host");
  const enabled = process.env.REPLAB_LOCAL_ANALYTICS_ENABLED === "true";
  const authBaseUrl = process.env.BETTER_AUTH_URL;
  const production = process.env.NODE_ENV === "production";
  const e2eSyntheticFixtureAllowed = isE2eSyntheticDatasetAllowed(
    enabled,
    production,
    process.env.REPLAB_LOCAL_ANALYTICS_E2E_TEST,
    PRIVATE_DATA_PATH,
    E2E_FIXTURE_PATH,
  );
  if (
    !isLocalAnalyticsRequestAllowed(
      enabled,
      hostHeader,
      authBaseUrl,
      production && !e2eSyntheticFixtureAllowed,
    )
  ) {
    return (
      <div className="animate-fade-rise">
        <PageHeader
          eyebrow="Local multisource analytics"
          title="Local data view is disabled"
          description="This private dataset viewer is available only in explicitly enabled local development through a loopback address."
          actions={<Link href="/progress" className={buttonVariants({ variant: "secondary", size: "sm" })}>Back to Progress</Link>}
        />
        <section className="surface-card p-5 text-sm text-muted">
          Set <code>REPLAB_LOCAL_ANALYTICS_ENABLED=true</code> in your development environment, then open RepLab through <code>localhost</code> or <code>127.0.0.1</code>. Production builds refuse this view even if the flag is set.
        </section>
      </div>
    );
  }
  let text: string;
  try {
    text = await readFile(PRIVATE_DATA_PATH, "utf8");
  } catch {
    return (
      <div className="animate-fade-rise">
        <PageHeader
          eyebrow="Local multisource analytics"
          title="No private dataset found"
          description="Place your JSON export at data/local/replab-locked-in-2026.json. The data/local directory is ignored by Git and is never part of a public test fixture."
          actions={<Link href="/progress" className={buttonVariants({ variant: "secondary", size: "sm" })}>Back to Progress</Link>}
        />
        <section className="surface-card p-5 text-sm text-muted">
          This page reads the file on the server only after sign-in. Do not copy personal measurements into fixtures, screenshots, issue reports or commits.
        </section>
      </div>
    );
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return (
      <div className="animate-fade-rise">
        <PageHeader
          eyebrow="Local multisource analytics"
          title="Dataset could not be read"
          description="The configured local file is not valid JSON. The source file was not modified."
          actions={<Link href="/progress" className={buttonVariants({ variant: "secondary", size: "sm" })}>Back to Progress</Link>}
        />
      </div>
    );
  }
  const parsed = parseMultisourceDataset(raw);
  if (!parsed.ok) {
    return (
      <div className="animate-fade-rise">
        <PageHeader
          eyebrow="Local multisource analytics"
          title="Dataset needs attention"
          description="The configured file did not match the supported schema. The source file was not modified."
          actions={<Link href="/progress" className={buttonVariants({ variant: "secondary", size: "sm" })}>Back to Progress</Link>}
        />
        <section className="surface-card p-4" aria-label="Validation issues">
          <ul className="grid gap-2 text-sm text-muted">
            {parsed.issues.slice(0, 30).map((issue, index) => (
              <li key={`${issue.path}-${index}`}><code>{issue.path || "root"}</code>: {issue.message}</li>
            ))}
          </ul>
        </section>
      </div>
    );
  }
  const timeline = buildDailyTimeline(parsed.dataset);

  return (
    <div className="animate-fade-rise">
      <PageHeader
        eyebrow={`Private local data · ${parsed.dataset.period.timezone}`}
        title="Multisource fitness analytics"
        description={`Validated ${parsed.diagnostics.dayCount} local calendar days from ${parsed.dataset.period.start} through ${parsed.dataset.period.end}. Source provenance is retained; missing measurements remain unknown.`}
        actions={<Link href="/progress" className={buttonVariants({ variant: "secondary", size: "sm" })}>RepLab Progress</Link>}
      />
      {parsed.diagnostics.warnings.length ? (
        <aside className="mb-4 rounded-xl border border-line bg-surface p-4 text-sm" aria-label="Import diagnostics">
          <h2 className="font-bold">Import diagnostics</h2>
          <ul className="mt-2 grid gap-1 text-muted">{parsed.diagnostics.warnings.map((warning) => <li key={warning}>• {warning}</li>)}</ul>
        </aside>
      ) : null}
      <MultisourceDashboard initialTimeline={timeline} diagnostics={parsed.diagnostics} />
    </div>
  );
}
