"use client";

import { useActionState, useState } from "react";
import { CircleAlert, Trash2 } from "lucide-react";
import { deleteAccountAction, type PrivacyFormState } from "@/app/actions/privacy";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { clearAllLocalDrafts } from "@/lib/workouts/local-draft";

const initialState: PrivacyFormState = { error: null };

export function DeleteAccountButton({ email }: { email: string }) {
  const [state, formAction, pending] = useActionState(deleteAccountAction, initialState);
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant="danger"
        size="sm"
        onClick={() => setOpen(true)}
      >
        <Trash2 aria-hidden="true" className="size-4" />
        Delete account
      </Button>

      <Sheet
        open={open}
        onClose={() => {
          if (!pending) setOpen(false);
        }}
        dismissible={!pending}
        eyebrow="Delete account"
        title="Delete your RepLab account?"
        description={`This permanently deletes ${email}, every workout, routine, check-in, experiment and consent record. There is no recovery.`}
      >
        <form
          action={formAction}
          className="grid gap-4"
          onSubmit={() => {
            try {
              clearAllLocalDrafts(window.localStorage);
            } catch {
              // Storage may be unavailable; account deletion still proceeds.
            }
          }}
        >
          <div className="flex items-start gap-2.5 rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-3 text-sm text-danger">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <p>
              Export your data first if you want a copy. Account deletion cannot be undone and does
              not remove the synthetic demo data, which is not part of your account.
            </p>
          </div>

          <label className="field-label">
            Confirm your password
            <input
              className="field-input"
              type="password"
              name="password"
              autoComplete="current-password"
              required
              minLength={1}
              maxLength={128}
              disabled={pending}
            />
          </label>

          <label className="field-label">
            Type DELETE to confirm
            <input
              className="field-input"
              type="text"
              name="confirmation"
              autoComplete="off"
              required
              placeholder="DELETE"
              disabled={pending}
            />
          </label>

          {state.error ? (
            <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-3 text-sm text-danger">
              {state.error}
            </p>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              Keep account
            </Button>
            <Button type="submit" variant="danger" disabled={pending}>
              {pending ? <Spinner label="Deleting account" /> : "Delete account permanently"}
            </Button>
          </div>
        </form>
      </Sheet>
    </>
  );
}
