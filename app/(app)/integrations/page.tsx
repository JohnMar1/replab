import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { HevyIntegrationPanel } from "@/components/hevy-integration-panel";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { hevyOAuthConfig } from "@/lib/integrations/hevy/credentials";
import { getHevyConnectionSummary } from "@/lib/integrations/hevy/sync";

export const metadata: Metadata = { title: "Integrations" };
export const dynamic = "force-dynamic";

function oauthNotice(result: string | undefined): string | undefined {
  switch (result) {
    case "connected":
      return "Hevy connected. Your first read-only sync is ready.";
    case "oauth-denied":
      return "Hevy OAuth was cancelled. No connection was changed.";
    case "oauth-unavailable":
      return "OAuth is not enabled. The required approval and server configuration are not present.";
    case "oauth-error":
      return "Hevy OAuth could not be completed. No tokens were saved; try again or use a personal API key.";
    default:
      return undefined;
  }
}

export default async function IntegrationsPage({
  searchParams,
}: {
  searchParams: Promise<{ hevy?: string }>;
}) {
  const user = await requireUser();
  const db = getDb();
  const [query, connection] = await Promise.all([
    searchParams,
    getHevyConnectionSummary(db, user.id),
  ]);
  const oauth = hevyOAuthConfig();

  return (
    <div className="animate-fade-rise">
      <PageHeader
        eyebrow="Your data sources"
        title="Integrations"
        description="Bring your own workout history into RepLab without changing the source account. Imported workouts are read-only; your RepLab context stays yours."
      />
      <HevyIntegrationPanel
        initialConnection={connection}
        oauthEnabled={oauth.enabled}
        notice={oauthNotice(query.hevy)}
      />
    </div>
  );
}
