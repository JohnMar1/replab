"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";

export function DeleteExperimentButton({
  experimentId,
  title,
  redirectTo = "/experiments",
}: {
  experimentId: string;
  title: string;
  redirectTo?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete() {
    if (busy || !ack) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/experiments/${experimentId}`, { method: "DELETE" });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (response.ok && data?.ok) {
        setOpen(false);
        router.push(redirectTo);
        router.refresh();
        return;
      }
      setError(data?.error ?? "Unable to delete this experiment. Please try again.");
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="text-danger hover:bg-danger/10"
        onClick={() => {
          setAck(false);
          setError(null);
          setOpen(true);
        }}
      >
        <Trash2 aria-hidden="true" className="size-4" />
        Delete
      </Button>

      <Sheet
        open={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        dismissible={!busy}
        eyebrow="Delete experiment"
        title={`Delete “${title}”?`}
        description="This permanently removes the experiment, its criteria versions and its observation membership rows. Your workouts and check-ins are not deleted."
      >
        <div className="grid gap-4">
          <div className="flex items-start gap-2.5 rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-3 text-sm text-danger">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <p>This action cannot be undone. Archived versions are deleted too.</p>
          </div>
          <label className="flex min-h-11 cursor-pointer items-start gap-2.5 rounded-lg border border-line bg-bg px-3.5 py-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-[var(--accent)]"
              checked={ack}
              onChange={(event) => setAck(event.target.checked)}
              disabled={busy}
            />
            <span>I understand this experiment and its version history will be permanently deleted.</span>
          </label>
          {error ? (
            <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-3 text-sm text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              Keep experiment
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => void handleDelete()}
              disabled={busy || !ack}
            >
              {busy ? <Spinner label="Deleting experiment" /> : "Delete permanently"}
            </Button>
          </div>
        </div>
      </Sheet>
    </>
  );
}
