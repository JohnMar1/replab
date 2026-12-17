"use client";

import { CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="surface-card mx-auto mt-10 flex max-w-md flex-col items-center px-6 py-10 text-center" role="alert">
      <span className="grid size-11 place-items-center rounded-xl border border-danger/40 bg-danger/10 text-danger">
        <CircleAlert aria-hidden="true" className="size-5" />
      </span>
      <h1 className="mt-4 text-lg font-bold">Something went wrong</h1>
      <p className="mt-1.5 text-sm leading-relaxed text-muted">
        This page could not be loaded. Your saved workouts are unaffected. Try again, or return to Today.
      </p>
      <Button variant="primary" className="mt-5" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
