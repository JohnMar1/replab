"use client";

import { useActionState, useState } from "react";
import { CircleAlert, Trash2 } from "lucide-react";
import { deleteAllCheckInsAction, type PrivacyFormState } from "@/app/actions/privacy";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";

const initialState: PrivacyFormState = { error: null };

export function DeleteCheckInsButton({ count }: { count: number }) {
  const [state, formAction, pending] = useActionState(deleteAllCheckInsAction, initialState);
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant="danger"
        size="sm"
        onClick={() => setOpen(true)}
        disabled={count === 0}
      >
        <Trash2 aria-hidden="true" className="size-4" />
        {count === 0 ? "No check-ins to delete" : "Delete check-in data"}
      </Button>

      <Sheet
        open={open}
        onClose={() => {
          if (!pending) setOpen(false);
        }}
        dismissible={!pending}
        eyebrow="Delete context data"
        title={`Delete all ${count} check-in${count === 1 ? "" : "s"}?`}
        description="This removes sleep, energy, meal, caffeine, stress, soreness and note context from every workout. Your workouts, routines, sets and experiments are kept."
      >
        <form action={formAction} className="grid gap-4">
          <div className="flex items-start gap-2.5 rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-3 text-sm text-danger">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <p>
              This cannot be undone. Workout analyses that use context will treat every session as
              missing context rather than assuming zero.
            </p>
          </div>

          <label className="flex min-h-11 cursor-pointer items-start gap-2.5 rounded-lg border border-line bg-bg px-3.5 py-3 text-sm">
            <input
              type="checkbox"
              name="confirm"
              className="mt-0.5 size-4 accent-[var(--accent)]"
              required
              disabled={pending}
            />
            <span>I understand all check-in context data will be permanently deleted.</span>
          </label>

          {state.error ? (
            <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-3 text-sm text-danger">
              {state.error}
            </p>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              Keep check-ins
            </Button>
            <Button type="submit" variant="danger" disabled={pending}>
              {pending ? <Spinner label="Deleting check-ins" /> : "Delete permanently"}
            </Button>
          </div>
        </form>
      </Sheet>
    </>
  );
}
