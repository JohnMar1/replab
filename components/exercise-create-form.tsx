"use client";

import { useActionState, useState } from "react";
import { Check, CircleAlert } from "lucide-react";
import { createCustomExerciseAction, type ExerciseFormState } from "@/app/actions/exercises";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { MUSCLE_GROUPS } from "@/lib/exercises/builtin";

const initialState: ExerciseFormState = { error: null, success: null };

const metricOptions = [
  { value: "load", label: "Weight + reps" },
  { value: "reps", label: "Bodyweight reps" },
  { value: "weighted_bodyweight", label: "Weighted bodyweight" },
  { value: "assisted_bodyweight", label: "Assisted bodyweight" },
  { value: "duration", label: "Duration" },
  { value: "distance_duration", label: "Distance + duration" },
  { value: "distance_load", label: "Distance + load" },
] as const;

export function ExerciseCreateForm() {
  const [state, formAction, pending] = useActionState(createCustomExerciseAction, initialState);
  const [metric, setMetric] = useState<string>("load");

  return (
    <form action={formAction} className="grid gap-4">
      {state.error ? (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {state.error}
        </p>
      ) : null}
      {state.success ? (
        <p role="status" className="flex items-center gap-2 rounded-lg border border-accent/35 bg-accent-soft px-3 py-2 text-sm text-accent">
          <Check aria-hidden="true" className="size-4 shrink-0" />
          {state.success}
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="field-label">
          Name
          <input className="field-input" name="name" required maxLength={80} placeholder="Trap bar deadlift" />
        </label>
        <label className="field-label">
          Equipment <span className="font-normal">(optional)</span>
          <input className="field-input" name="equipment" maxLength={60} placeholder="Trap bar" />
        </label>
        <label className="field-label">
          Exercise type
          <select className="field-input" name="metric" value={metric} onChange={(event) => setMetric(event.target.value)}>
            {metricOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        {metric === "load" ? (
          <label className="field-label">
            Load convention
            <select className="field-input" name="convention" defaultValue="total" required>
              <option value="total">Total load</option>
              <option value="per_side">Per side</option>
              <option value="per_dumbbell">Per dumbbell</option>
            </select>
          </label>
        ) : null}
      </div>

      <fieldset>
        <legend className="field-label mb-2">Primary muscles (optional)</legend>
        <div className="flex flex-wrap gap-2">
          {MUSCLE_GROUPS.map((muscle) => (
            <label
              key={muscle}
              className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full border border-line bg-bg px-3 text-xs font-medium text-muted has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:checked]:text-accent"
            >
              <input type="checkbox" name="primaryMuscles" value={muscle} className="accent-[var(--accent)]" />
              {muscle}
            </label>
          ))}
        </div>
      </fieldset>

      <label className="field-label">
        Instructions <span className="font-normal">(optional)</span>
        <textarea
          className="field-input min-h-20 resize-y"
          name="instructions"
          maxLength={1000}
          placeholder="A short cue for how to perform the movement."
        />
      </label>

      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? <Spinner label="Adding exercise" className="text-accent-ink" /> : "Add custom exercise"}
        </Button>
        <p className="text-xs text-muted">Custom exercises are private to your account.</p>
      </div>
    </form>
  );
}
