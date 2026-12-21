"use client";

import { useState } from "react";
import { CheckCircle2, CircleAlert, Copy, Database, Link2, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import type { HevyConnectionSummary } from "@/lib/integrations/hevy/sync";
import type { HevyResourceType } from "@/lib/integrations/hevy/types";
import { cn } from "@/lib/utils";

const resourceLabels: Record<HevyResourceType, string> = {
  workout: "Workouts",
  exercise_template: "Exercise templates",
  routine: "Routines",
  routine_folder: "Routine folders",
  body_measurement: "Body measurements",
};

const resourceOrder: HevyResourceType[] = [
  "workout",
  "routine",
  "exercise_template",
  "routine_folder",
  "body_measurement",
];

interface ApiResponse {
  ok?: boolean;
  error?: string;
  complete?: boolean;
  busy?: boolean;
  phase?: string;
  page?: number;
  pageCount?: number | null;
  retryAfterAt?: string | null;
}

type ConnectionResponse = Omit<
  HevyConnectionSummary,
  "syncStartedAt" | "lastSyncAt" | "retryAfterAt"
> & {
  syncStartedAt: Date | string | null;
  lastSyncAt: Date | string | null;
  retryAfterAt: Date | string | null;
};

function normalizedConnection(
  connection: ConnectionResponse | null | undefined,
): HevyConnectionSummary | null {
  if (!connection) return null;
  const toDate = (value: Date | string | null) =>
    value === null ? null : value instanceof Date ? value : new Date(value);
  return {
    ...connection,
    syncStartedAt: toDate(connection.syncStartedAt),
    lastSyncAt: toDate(connection.lastSyncAt),
    retryAfterAt: toDate(connection.retryAfterAt),
  };
}

function formatTime(value: Date | null): string {
  if (!value) return "Not synced yet";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(value);
}

export function HevyIntegrationPanel({
  initialConnection,
  oauthEnabled,
  notice,
}: {
  initialConnection: HevyConnectionSummary | null;
  oauthEnabled: boolean;
  notice?: string;
}) {
  const [connection, setConnection] = useState(initialConnection);
  const [apiKey, setApiKey] = useState("");
  const [message, setMessage] = useState<string | null>(notice ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [deleteConfirmed, setDeleteConfirmed] = useState(false);

  async function refreshConnection() {
    const response = await fetch("/api/integrations/hevy", { cache: "no-store" });
    const payload = (await response.json().catch(() => null)) as
      | { connection?: ConnectionResponse | null }
      | null;
    if (response.ok && payload) setConnection(normalizedConnection(payload.connection));
  }

  async function connectWithApiKey(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!apiKey || busy) return;
    const submittedKey = apiKey;
    setApiKey("");
    setBusy(true);
    setError(null);
    setMessage("Checking the key securely with Hevy…");
    try {
      const response = await fetch("/api/integrations/hevy/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: submittedKey }),
      });
      const payload = (await response.json().catch(() => null)) as ApiResponse | null;
      if (!response.ok || !payload?.ok) {
        setError(payload?.error ?? "Could not connect to Hevy.");
        setMessage(null);
        return;
      }
      setMessage("Hevy connected. Starting your first sync…");
      await refreshConnection();
      await syncInBatches();
    } catch {
      setError("Could not reach RepLab. Check your connection and try again.");
      setMessage(null);
    } finally {
      setBusy(false);
    }
  }

  async function syncInBatches() {
    setError(null);
    for (let index = 0; index < 20; index += 1) {
      const response = await fetch("/api/integrations/hevy/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const payload = (await response.json().catch(() => null)) as ApiResponse | null;
      await refreshConnection();
      if (!response.ok || !payload?.ok) {
        setError(payload?.error ?? "Sync stopped. Try again from this page.");
        setMessage(null);
        return;
      }
      if (payload.busy) {
        setMessage("Another sync step is finishing. You can continue in a moment.");
        return;
      }
      if (payload.retryAfterAt) {
        setMessage(`Hevy's request limit is active. Try again after ${formatTime(new Date(payload.retryAfterAt))}.`);
        return;
      }
      if (payload.complete) {
        setMessage("Hevy sync complete. Your workout log is read-only; RepLab context stays editable.");
        return;
      }
      setMessage(
        `Syncing ${payload.phase?.replaceAll("_", " ") ?? "history"} · page ${payload.page ?? 1}${payload.pageCount ? ` of ${payload.pageCount}` : ""}.`,
      );
    }
    setMessage("Sync is continuing. Select Continue sync to process the next batch; scheduled sync can also resume it.");
  }

  async function startManualSync() {
    if (busy) return;
    setBusy(true);
    try {
      await syncInBatches();
    } catch {
      setError("Could not reach RepLab. Your saved sync progress is safe; try again.");
      setMessage(null);
    } finally {
      setBusy(false);
    }
  }

  async function disconnect(deleteImportedData: boolean) {
    if (busy || (deleteImportedData && !deleteConfirmed)) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/integrations/hevy/disconnect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deleteImportedData }),
      });
      const payload = (await response.json().catch(() => null)) as ApiResponse | null;
      if (!response.ok || !payload?.ok) {
        setError(payload?.error ?? "Could not disconnect Hevy.");
        return;
      }
      setConnection(null);
      setApiKey("");
      setMessage(
        deleteImportedData
          ? "Hevy disconnected. Imported workout data was removed; RepLab check-ins and context were kept."
          : "Hevy disconnected. Imported workout history was kept as RepLab-owned data.",
      );
      setDisconnectOpen(false);
      setDeleteConfirmed(false);
    } catch {
      setError("Could not reach RepLab. The connection was not changed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4">
      {message ? (
        <p
          role="status"
          className="flex items-start gap-2 rounded-xl border border-accent/35 bg-accent-soft px-4 py-3 text-sm text-accent"
        >
          <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{message}</span>
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}

      {connection ? (
        <section className="surface-card p-5 md:p-6" aria-labelledby="hevy-connection-heading">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-accent/35 bg-accent-soft text-accent">
                <Link2 aria-hidden="true" className="size-5" />
              </span>
              <div>
                <p className="eyebrow">Connected account</p>
                <h2 id="hevy-connection-heading" className="mt-1 text-lg font-bold">
                  {connection.username ? `@${connection.username}` : "Hevy account"}
                </h2>
                <p className="mt-1 text-sm text-muted">
                  {connection.authType === "oauth" ? "OAuth read access" : "Personal API key"} ·{" "}
                  {connection.status === "syncing"
                    ? `Syncing ${connection.syncPhase.replaceAll("_", " ")}`
                    : connection.status === "error"
                      ? "Needs attention"
                      : "Connected"}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={startManualSync} disabled={busy}>
                {busy ? <Spinner label="Syncing Hevy" /> : <RefreshCw aria-hidden="true" className="size-4" />}
                {busy ? "Syncing…" : connection.status === "syncing" ? "Continue sync" : "Sync now"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setDisconnectOpen(true)}
                disabled={busy}
              >
                <Trash2 aria-hidden="true" className="size-4" />
                Disconnect
              </Button>
            </div>
          </div>

          {connection.status === "error" && connection.lastSyncError ? (
            <p className="mt-4 rounded-lg border border-danger/30 bg-danger/5 px-3 py-2.5 text-sm text-danger">
              {connection.lastSyncError}
            </p>
          ) : null}

          <dl className="mt-5 grid gap-2 text-sm sm:grid-cols-2">
            {resourceOrder.map((type) => (
              <div
                key={type}
                className="flex items-center justify-between gap-3 rounded-lg border border-line bg-bg px-3 py-2.5"
              >
                <dt className="text-muted">{resourceLabels[type]}</dt>
                <dd className="font-mono font-semibold">{connection.counts[type]}</dd>
              </div>
            ))}
            <div className="rounded-lg border border-line bg-bg px-3 py-2.5 sm:col-span-2">
              <dt className="text-xs text-muted">Last successful sync</dt>
              <dd className="mt-0.5 font-medium">{formatTime(connection.lastSyncAt)}</dd>
            </div>
          </dl>

          <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-muted">
            <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent" />
            Hevy workout facts are read-only here. Check-ins, notes and analysis belong to RepLab and
            are preserved when synced records change.
          </p>
        </section>
      ) : (
        <section className="surface-card grid gap-5 p-5 md:p-6" aria-labelledby="hevy-connect-heading">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-accent/35 bg-accent-soft text-accent">
              <Database aria-hidden="true" className="size-5" />
            </span>
            <div>
              <p className="eyebrow">Read-only workout history</p>
              <h2 id="hevy-connect-heading" className="mt-1 text-lg font-bold">
                Connect your Hevy account
              </h2>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
                RepLab imports your workouts, routines, exercise templates and body measurements for
                private analytics. It never writes to Hevy. Your personal API key is sent only to
                RepLab over this secure connection and stored encrypted on the server.
              </p>
            </div>
          </div>

          <form onSubmit={connectWithApiKey} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <label className="grid gap-1.5 text-sm font-semibold">
              Hevy personal API key
              <input
                type="password"
                name="apiKey"
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                autoComplete="off"
                spellCheck={false}
                required
                minLength={16}
                maxLength={512}
                className="min-h-11 w-full rounded-xl border border-line bg-bg px-3.5 text-sm font-normal text-ink outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25"
                placeholder="Paste your personal Hevy API key"
              />
            </label>
            <Button type="submit" variant="primary" disabled={busy || apiKey.length < 16}>
              {busy ? <Spinner label="Connecting Hevy" /> : <Link2 aria-hidden="true" className="size-4" />}
              {busy ? "Connecting…" : "Connect Hevy"}
            </Button>
          </form>

          <div className="rounded-xl border border-line bg-bg px-4 py-3 text-sm">
            <p className="font-semibold">Find the personal API key in Hevy</p>
            <p className="mt-1 text-muted">
              Create a key in your Hevy account settings. It can access only the account that
              generated it. RepLab does not request or need write permissions.
            </p>
          </div>

          {oauthEnabled ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <p className="max-w-xl text-xs leading-relaxed text-muted">
                Alternatively, connect with Hevy&apos;s approved OAuth read-only flow.
              </p>
              <a
                href="/api/integrations/hevy/oauth/start"
                className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}
              >
                Continue with Hevy OAuth
              </a>
            </div>
          ) : (
            <p className="border-t border-line pt-4 text-xs leading-relaxed text-muted">
              OAuth is currently unavailable. Hevy approval is required before RepLab can enable
              workout mirroring for other accounts; personal API-key connections are available above.
            </p>
          )}
        </section>
      )}

      <Sheet
        open={disconnectOpen}
        onClose={() => {
          if (!busy) {
            setDisconnectOpen(false);
            setDeleteConfirmed(false);
          }
        }}
        dismissible={!busy}
        eyebrow="Disconnect Hevy"
        title="What should happen to imported data?"
        description="Disconnecting removes the encrypted credential. Choose separately whether the imported workout facts should remain in RepLab."
      >
        <div className="grid gap-3">
          <p className="rounded-lg border border-line bg-bg px-3.5 py-3 text-sm text-muted">
            RepLab-owned check-ins and context are kept either way. Keeping imported data converts
            the current local copies into ordinary RepLab records.
          </p>
          <label className="flex min-h-11 cursor-pointer items-start gap-2.5 rounded-lg border border-danger/40 bg-danger/5 px-3.5 py-3 text-sm">
            <input
              type="checkbox"
              checked={deleteConfirmed}
              onChange={(event) => setDeleteConfirmed(event.target.checked)}
              className="mt-0.5 size-4 accent-[var(--danger)]"
              disabled={busy}
            />
            <span>
              I understand that imported Hevy workouts, routines and measurements will be removed.
              Check-ins and context will stay.
            </span>
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button type="button" variant="secondary" onClick={() => void disconnect(false)} disabled={busy}>
              {busy ? <Spinner label="Disconnecting Hevy" /> : <Copy aria-hidden="true" className="size-4" />}
              Disconnect, keep data
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => void disconnect(true)}
              disabled={busy || !deleteConfirmed}
            >
              <Trash2 aria-hidden="true" className="size-4" />
              Disconnect and delete
            </Button>
          </div>
        </div>
      </Sheet>
    </div>
  );
}
