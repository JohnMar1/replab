"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { CircleAlert, FlaskConical, Info } from "lucide-react";
import { saveExperimentAction, type ExperimentFormState } from "@/app/actions/experiments";
import { Button, buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { ExplorerFilters } from "@/lib/analytics/context";

export interface ExperimentExerciseOption {
  key: string;
  label: string;
  metric: string;
  workoutCount: number;
}

export interface ExperimentOutcomeOption {
  id: string;
  label: string;
  description: string;
  unit: string;
}

export interface ExperimentFactorOption {
  id: string;
  label: string;
  description: string;
  groups: [string, string];
}

export interface ExperimentRoutineOption {
  value: string;
  label: string;
}

export interface ExperimentFormInitial {
  id?: string;
  title: string;
  question: string;
  factor: string;
  exerciseKey: string;
  outcome: string;
  filters: ExplorerFilters;
  targetN: number | null;
  dateRangeStart: string | null;
  dateRangeEnd: string | null;
}

interface FormState {
  title: string;
  question: string;
  factor: string;
  exerciseKey: string;
  outcome: string;
  routine: string;
  position: "all" | "first" | "later";
  repMin: string;
  repMax: string;
  rpeMin: string;
  rpeMax: string;
  targetN: string;
  dateRangeStart: string;
  dateRangeEnd: string;
}

const initialState: ExperimentFormState = { error: null };
const fieldClass = "field-input";

function nullableNumber(raw: string): number | null {
  if (raw.trim() === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export function ExperimentForm({
  initial,
  factors,
  exerciseOptions,
  outcomesByExercise,
  routineOptions,
  cancelHref,
  submitLabel,
}: {
  initial: ExperimentFormInitial;
  factors: ExperimentFactorOption[];
  exerciseOptions: ExperimentExerciseOption[];
  outcomesByExercise: Record<string, ExperimentOutcomeOption[]>;
  routineOptions: ExperimentRoutineOption[];
  cancelHref: string;
  submitLabel: string;
}) {
  const [state, formAction, pending] = useActionState(saveExperimentAction, initialState);
  const [form, setForm] = useState<FormState>(() => ({
    title: initial.title,
    question: initial.question,
    factor: initial.factor,
    exerciseKey: initial.exerciseKey,
    outcome: initial.outcome,
    routine: initial.filters.routine,
    position: initial.filters.position,
    repMin:
      initial.filters.repMin === null || initial.filters.repMin === undefined
        ? ""
        : String(initial.filters.repMin),
    repMax:
      initial.filters.repMax === null || initial.filters.repMax === undefined
        ? ""
        : String(initial.filters.repMax),
    rpeMin:
      initial.filters.rpeMin === null || initial.filters.rpeMin === undefined
        ? ""
        : String(initial.filters.rpeMin),
    rpeMax:
      initial.filters.rpeMax === null || initial.filters.rpeMax === undefined
        ? ""
        : String(initial.filters.rpeMax),
    targetN: initial.targetN === null ? "" : String(initial.targetN),
    dateRangeStart: initial.dateRangeStart ?? "",
    dateRangeEnd: initial.dateRangeEnd ?? "",
  }));

  function update(patch: Partial<FormState>) {
    setForm((current) => ({ ...current, ...patch }));
  }

  const selectedFactor = factors.find((factor) => factor.id === form.factor) ?? factors[0];
  const selectedExercise =
    exerciseOptions.find((option) => option.key === form.exerciseKey) ?? exerciseOptions[0];
  const selectedOutcomes = outcomesByExercise[form.exerciseKey] ?? [];
  const selectedOutcome =
    selectedOutcomes.find((outcome) => outcome.id === form.outcome) ?? selectedOutcomes[0] ?? null;

  function handleExerciseChange(nextKey: string) {
    const nextOutcomes = outcomesByExercise[nextKey] ?? [];
    update({
      exerciseKey: nextKey,
      outcome: nextOutcomes[0]?.id ?? form.outcome,
    });
  }

  const payload = {
    title: form.title,
    question: form.question.trim() === "" ? null : form.question,
    factor: form.factor,
    exerciseKey: form.exerciseKey,
    outcome: selectedOutcome?.id ?? form.outcome,
    filters: {
      routine: form.routine,
      position: form.position,
      repMin: nullableNumber(form.repMin),
      repMax: nullableNumber(form.repMax),
      rpeMin: nullableNumber(form.rpeMin),
      rpeMax: nullableNumber(form.rpeMax),
    },
    targetN: nullableNumber(form.targetN),
    dateRangeStart: form.dateRangeStart.trim() === "" ? null : form.dateRangeStart,
    dateRangeEnd: form.dateRangeEnd.trim() === "" ? null : form.dateRangeEnd,
  };

  return (
    <form action={formAction} className="grid gap-5">
      <input type="hidden" name="experimentId" value={initial.id ?? ""} />
      <input type="hidden" name="payload" value={JSON.stringify(payload)} />

      <section className="surface-card p-4 md:p-5">
        <div className="mb-4 flex items-center gap-2">
          <FlaskConical aria-hidden="true" className="size-4 text-accent" />
          <h2 className="text-base font-bold tracking-tight">Question and registration</h2>
        </div>
        <div className="grid gap-4">
          <label className="grid gap-1.5 text-xs font-semibold text-muted">
            Title
            <input
              type="text"
              value={form.title}
              onChange={(event) => update({ title: event.target.value })}
              maxLength={100}
              required
              placeholder="e.g. Sleep and bench press strength"
              className={fieldClass}
            />
          </label>
          <label className="grid gap-1.5 text-xs font-semibold text-muted">
            Question <span className="font-normal">(optional)</span>
            <textarea
              value={form.question}
              onChange={(event) => update({ question: event.target.value })}
              maxLength={500}
              rows={2}
              placeholder="What do you want to compare in your own training?"
              className={fieldClass}
            />
          </label>
          <div className="flex items-start gap-2.5 rounded-lg border border-line bg-bg px-3.5 py-3 text-xs leading-relaxed text-muted">
            <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent" />
            <p>
              Saving registers these criteria with a version number. Later edits that change the
              exercise, factor, outcome, filters, target or date window create a new version and
              recompute observation membership for that version. Labels describe
              retrospective/prospective timing from the date window; results stay observational.
            </p>
          </div>
        </div>
      </section>

      <section className="surface-card p-4 md:p-5">
        <div className="mb-4">
          <h2 className="text-base font-bold tracking-tight">Comparison criteria</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Each completed workout contributes at most one observation. Warm-up, drop, failure and
            incomplete sets are excluded; missing context stays unknown and never becomes zero.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="grid gap-1.5 text-xs font-semibold text-muted md:col-span-2">
            Exercise (from your completed workouts)
            <select
              value={form.exerciseKey}
              onChange={(event) => handleExerciseChange(event.target.value)}
              className={fieldClass}
            >
              {exerciseOptions.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label} · {option.workoutCount} session
                  {option.workoutCount === 1 ? "" : "s"}
                </option>
              ))}
            </select>
          </label>

          <label className="grid gap-1.5 text-xs font-semibold text-muted">
            Context factor
            <select
              value={form.factor}
              onChange={(event) => update({ factor: event.target.value })}
              className={fieldClass}
            >
              {factors.map((factor) => (
                <option key={factor.id} value={factor.id}>
                  {factor.label}
                </option>
              ))}
            </select>
          </label>

          <label className="grid gap-1.5 text-xs font-semibold text-muted">
            Outcome
            <select
              value={selectedOutcome?.id ?? ""}
              onChange={(event) => update({ outcome: event.target.value })}
              className={fieldClass}
            >
              {selectedOutcomes.map((outcome) => (
                <option key={outcome.id} value={outcome.id}>
                  {outcome.label}
                </option>
              ))}
            </select>
          </label>

          {selectedFactor ? (
            <div className="rounded-lg border border-line bg-bg px-3.5 py-3 text-xs leading-relaxed text-muted md:col-span-2">
              <p>
                <span className="font-semibold text-ink">{selectedFactor.label}:</span>{" "}
                {selectedFactor.description} Groups: “{selectedFactor.groups[0]}” vs “
                {selectedFactor.groups[1]}”.
              </p>
              {selectedExercise ? (
                <p className="mt-1">
                  Exercise metric: {selectedExercise.metric}.{" "}
                  {selectedOutcome ? selectedOutcome.description : "Choose a supported outcome."}
                </p>
              ) : null}
            </div>
          ) : null}

          <label className="grid gap-1.5 text-xs font-semibold text-muted">
            Target observations <span className="font-normal">(optional)</span>
            <input
              type="number"
              min={1}
              max={1000}
              step={1}
              inputMode="numeric"
              value={form.targetN}
              onChange={(event) => update({ targetN: event.target.value })}
              placeholder="e.g. 16"
              className={fieldClass}
            />
            <span className="font-normal text-muted">
              Your own goal. It never overrides the sample-size labels.
            </span>
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1.5 text-xs font-semibold text-muted">
              Start date
              <input
                type="date"
                value={form.dateRangeStart}
                onChange={(event) => update({ dateRangeStart: event.target.value })}
                className={fieldClass}
              />
            </label>
            <label className="grid gap-1.5 text-xs font-semibold text-muted">
              End date
              <input
                type="date"
                value={form.dateRangeEnd}
                onChange={(event) => update({ dateRangeEnd: event.target.value })}
                className={fieldClass}
              />
            </label>
            <p className="col-span-2 text-[0.68rem] leading-relaxed text-muted">
              Uses each workout’s local date. Leave empty for all completed sessions; a past window
              is labelled retrospective, a future window prospective.
            </p>
          </div>
        </div>
      </section>

      <section className="surface-card p-4 md:p-5">
        <div className="mb-4">
          <h2 className="text-base font-bold tracking-tight">Matching filters</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Optional filters are applied before the per-session outcome is summarized. Workouts that
            fail a filter stay listed as excluded with a reason.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="grid gap-1.5 text-xs font-semibold text-muted">
            Routine
            <select
              value={form.routine}
              onChange={(event) => update({ routine: event.target.value })}
              className={fieldClass}
            >
              <option value="all">All routines / open sessions</option>
              {routineOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label className="grid gap-1.5 text-xs font-semibold text-muted">
            Logged exercise position
            <select
              value={form.position}
              onChange={(event) =>
                update({ position: event.target.value as FormState["position"] })
              }
              className={fieldClass}
            >
              <option value="all">Any position</option>
              <option value="first">First exercise only</option>
              <option value="later">After the first</option>
            </select>
          </label>

          <label className="grid gap-1.5 text-xs font-semibold text-muted">
            Rep range (min / max)
            <span className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={0}
                max={999}
                step={1}
                inputMode="numeric"
                value={form.repMin}
                onChange={(event) => update({ repMin: event.target.value })}
                placeholder="Min"
                aria-label="Minimum reps"
                className={fieldClass}
              />
              <input
                type="number"
                min={0}
                max={999}
                step={1}
                inputMode="numeric"
                value={form.repMax}
                onChange={(event) => update({ repMax: event.target.value })}
                placeholder="Max"
                aria-label="Maximum reps"
                className={fieldClass}
              />
            </span>
          </label>

          <label className="grid gap-1.5 text-xs font-semibold text-muted">
            RPE range (min / max)
            <span className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={1}
                max={10}
                step={0.5}
                inputMode="decimal"
                value={form.rpeMin}
                onChange={(event) => update({ rpeMin: event.target.value })}
                placeholder="Min"
                aria-label="Minimum RPE"
                className={fieldClass}
              />
              <input
                type="number"
                min={1}
                max={10}
                step={0.5}
                inputMode="decimal"
                value={form.rpeMax}
                onChange={(event) => update({ rpeMax: event.target.value })}
                placeholder="Max"
                aria-label="Maximum RPE"
                className={fieldClass}
              />
            </span>
          </label>
        </div>
      </section>

      {state.error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-3 text-sm text-danger"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{state.error}</span>
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Link href={cancelHref} className={buttonVariants({ variant: "ghost" })}>
          Cancel
        </Link>
        <Button type="submit" variant="primary" disabled={pending || exerciseOptions.length === 0}>
          {pending ? <Spinner label="Saving experiment" className="text-accent-ink" /> : submitLabel}
        </Button>
      </div>
    </form>
  );
}
