"use client";

import { useActionState } from "react";
import { Check, CircleAlert } from "lucide-react";
import { updatePreferencesAction, type ProfileFormState } from "@/app/actions/profile";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { Units } from "@/lib/types";

const initialState: ProfileFormState = { error: null, success: null };

export function SettingsForm({
  user,
  timezones,
}: {
  user: {
    name: string;
    email: string;
    units: Units;
    timezone: string;
    weeklySessionGoal: number | null;
  };
  timezones: string[];
}) {
  const [state, formAction, pending] = useActionState(updatePreferencesAction, initialState);

  return (
    <form action={formAction} className="surface-card grid gap-4 p-5 md:p-6">
      <div>
        <h2 className="text-lg font-bold tracking-tight">Profile & preferences</h2>
        <p className="mt-1 text-sm text-muted">
          Units and timezone are used for display and for grouping workouts by local date.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="field-label">
          Name
          <input
            className="field-input"
            name="name"
            type="text"
            required
            maxLength={80}
            defaultValue={user.name}
            autoComplete="name"
          />
        </label>

        <label className="field-label">
          Email
          <input className="field-input opacity-70" type="email" value={user.email} readOnly disabled />
        </label>

        <label className="field-label">
          Units
          <select className="field-input" name="units" defaultValue={user.units}>
            <option value="kg">Kilograms (kg)</option>
            <option value="lb">Pounds (lb)</option>
          </select>
        </label>

        <label className="field-label">
          Weekly session goal <span className="text-muted">(optional)</span>
          <select
            className="field-input"
            name="weeklySessionGoal"
            defaultValue={user.weeklySessionGoal?.toString() ?? ""}
          >
            <option value="">No goal</option>
            {Array.from({ length: 14 }, (_, index) => index + 1).map((count) => (
              <option key={count} value={count}>
                {count} session{count === 1 ? "" : "s"} per week
              </option>
            ))}
          </select>
          <span className="text-xs font-normal leading-relaxed text-muted">
            A personal tracking target only. RepLab does not prescribe a training frequency.
          </span>
        </label>

        <label className="field-label">
          Timezone
          <select className="field-input" name="timezone" defaultValue={user.timezone}>
            {timezones.includes(user.timezone) ? null : <option value={user.timezone}>{user.timezone}</option>}
            {timezones.map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </select>
        </label>
      </div>

      {state.error ? (
        <p role="alert" className="flex items-center gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
          <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
          {state.error}
        </p>
      ) : null}
      {state.success ? (
        <p role="status" className="flex items-center gap-2 rounded-lg border border-accent/35 bg-accent-soft px-3 py-2 text-sm text-accent">
          <Check aria-hidden="true" className="size-4 shrink-0" />
          {state.success}
        </p>
      ) : null}

      <div>
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? <Spinner label="Saving" className="text-accent-ink" /> : "Save preferences"}
        </Button>
      </div>
    </form>
  );
}
