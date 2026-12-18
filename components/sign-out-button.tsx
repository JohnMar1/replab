"use client";

import { LogOut } from "lucide-react";
import { signOutAction } from "@/app/actions/auth";
import { Button } from "@/components/ui/button";
import { clearAllLocalDrafts } from "@/lib/workouts/local-draft";

/** Clears device-local workout drafts when signing out of a shared browser. */
export function SignOutButton({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  return (
    <form
      action={signOutAction}
      className={className}
      onSubmit={() => {
        try {
          clearAllLocalDrafts(window.localStorage);
        } catch {
          // Storage may be unavailable; sign-out still proceeds.
        }
      }}
    >
      <Button
        type="submit"
        variant="ghost"
        size={compact ? "sm" : "md"}
        className={compact ? "px-2.5" : "w-full justify-start px-3 font-medium"}
      >
        <LogOut aria-hidden="true" className={compact ? "size-4" : "size-[18px]"} />
        {compact ? <span className="sr-only sm:not-sr-only">Sign out</span> : "Sign out"}
      </Button>
    </form>
  );
}
