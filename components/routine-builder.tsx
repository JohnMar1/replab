"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { ArrowDown, ArrowUp, CircleAlert, Plus, Trash2 } from "lucide-react";
import { saveRoutineAction, type RoutineFormState } from "@/app/actions/routines";
import { Button, buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { Units } from "@/lib/types";

export interface BuilderExerciseOption {
  id: string;
  name: string;
  equipment: string;
  builtIn: boolean;
}

export interface RoutineBuilderInitial {
  id?: string;
  title: string;
  description: string;
  folder: string;
  exercises: {
    exerciseId: string;
    sets: number;
    minReps: number;
    maxReps: number;
    load: number | null;
    rpe: number | null;
    restSeconds: number | null;
  }[];
}

interface Row {
  key: string;
  exerciseId: string;
  sets: string;
  minReps: string;
  maxReps: string;
  load: string;
  rpe: string;
  restSeconds: string;
}

const initialState: RoutineFormState = { error: null };

function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);
}

function blankRow(exerciseId: string): Row {
  return {
    key: newKey(),
    exerciseId,
    sets: "3",
    minReps: "8",
    maxReps: "12",
    load: "",
    rpe: "",
    restSeconds: "90",
  };
}

function nullableNumber(raw: string): number | null {
  return raw.trim() === "" ? null : Number(raw);
}

export function RoutineBuilder({
  exercises,
  units,
  initial,
}: {
  exercises: BuilderExerciseOption[];
  units: Units;
  initial?: RoutineBuilderInitial;
}) {
  const [state, formAction, pending] = useActionState(saveRoutineAction, initialState);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [folder, setFolder] = useState(initial?.folder ?? "");
  const [rows, setRows] = useState<Row[]>(() =>
    (initial?.exercises ?? []).map((item) => ({
      key: newKey(),
      exerciseId: item.exerciseId,
      sets: String(item.sets),
      minReps: String(item.minReps),
      maxReps: String(item.maxReps),
      load: item.load === null ? "" : String(item.load),
      rpe: item.rpe === null ? "" : String(item.rpe),
      restSeconds: item.restSeconds === null ? "" : String(item.restSeconds),
    })),
  );

  const payload = {
    title,
    description: description.trim() === "" ? null : description,
    folder: folder.trim() === "" ? null : folder,
    exercises: rows.map((row) => ({
      exerciseId: row.exerciseId,
      sets: Number(row.sets),
      minReps: Number(row.minReps),
      maxReps: Number(row.maxReps),
      load: nullableNumber(row.load),
      rpe: nullableNumber(row.rpe),
      restSeconds: nullableNumber(row.restSeconds),
    })),
  };

  function updateRow(key: string, patch: Partial<Row>) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  function moveRow(index: number, direction: -1 | 1) {
    setRows((current) => {
      const target = index + direction;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function removeRow(key: string) {
    setRows((current) => current.filter((row) => row.key !== key));
  }

  function addRow() {
    if (exercises.length === 0) return;
    const used = new Set(rows.map((row) => row.exerciseId));
    const next = exercises.find((exercise) => !used.has(exercise.id)) ?? exercises[0];
    setRows((current) => [...current, blankRow(next.id)]);
  }

  return (
    <form action={formAction} className="grid gap-5">
      <input type="hidden" name="routineId" value={initial?.id ?? ""} />
      <input type="hidden" name="payload" value={JSON.stringify(payload)} />

      {state.error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-3 text-sm text-danger"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{state.error}</span>
        </p>
      ) : null}

      <section className="surface-card grid gap-4 p-5 md:p-6">
        <h2 className="text-base font-bold">Routine details</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="field-label md:col-span-2">
            Title
            <input
              className="field-input"
              name="title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              required
              maxLength={80}
              placeholder="Upper body A"
            />
          </label>
          <label className="field-label">
            Folder <span className="font-normal">(optional)</span>
            <input
              className="field-input"
              name="folder"
              value={folder}
              onChange={(event) => setFolder(event.target.value)}
              maxLength={60}
              placeholder="Push / Pull"
            />
          </label>
          <label className="field-label md:col-span-2">
            Description <span className="font-normal">(optional)</span>
            <textarea
              className="field-input min-h-20 resize-y"
              name="description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={500}
              placeholder="What is this session for?"
            />
          </label>
        </div>
      </section>

      <section className="grid gap-3" aria-label="Routine exercises">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-bold">Exercises</h2>
          <span className="text-xs text-muted">{rows.length} planned</span>
        </div>

        {rows.length === 0 ? (
          <div className="surface-card px-5 py-8 text-center">
            <p className="text-sm font-semibold">No exercises yet</p>
            <p className="mt-1 text-sm text-muted">Add the first movement to start building the routine.</p>
          </div>
        ) : null}

        {rows.map((row, index) => {
          const known = exercises.some((exercise) => exercise.id === row.exerciseId);
          return (
            <article key={row.key} className="surface-card p-4 md:p-5">
              <div className="flex flex-wrap items-end gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft font-mono text-xs font-bold text-accent">
                  {index + 1}
                </span>
                <label className="field-label min-w-[200px] flex-1">
                  Exercise
                  <select
                    className="field-input"
                    value={row.exerciseId}
                    onChange={(event) => updateRow(row.key, { exerciseId: event.target.value })}
                  >
                    {!known ? <option value={row.exerciseId}>Unavailable exercise</option> : null}
                    {exercises.map((exercise) => (
                      <option key={exercise.id} value={exercise.id}>
                        {exercise.name}
                        {exercise.equipment ? ` · ${exercise.equipment}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Move ${index + 1} up`}
                    disabled={index === 0}
                    onClick={() => moveRow(index, -1)}
                  >
                    <ArrowUp aria-hidden="true" className="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Move ${index + 1} down`}
                    disabled={index === rows.length - 1}
                    onClick={() => moveRow(index, 1)}
                  >
                    <ArrowDown aria-hidden="true" className="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove exercise ${index + 1}`}
                    onClick={() => removeRow(row.key)}
                  >
                    <Trash2 aria-hidden="true" className="size-4" />
                  </Button>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <label className="field-label">
                  Sets
                  <input
                    className="field-input font-mono"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={20}
                    step={1}
                    value={row.sets}
                    onChange={(event) => updateRow(row.key, { sets: event.target.value })}
                  />
                </label>
                <label className="field-label">
                  Min reps
                  <input
                    className="field-input font-mono"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={100}
                    step={1}
                    value={row.minReps}
                    onChange={(event) => updateRow(row.key, { minReps: event.target.value })}
                  />
                </label>
                <label className="field-label">
                  Max reps
                  <input
                    className="field-input font-mono"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={100}
                    step={1}
                    value={row.maxReps}
                    onChange={(event) => updateRow(row.key, { maxReps: event.target.value })}
                  />
                </label>
                <label className="field-label">
                  Load ({units}) <span className="font-normal">optional</span>
                  <input
                    className="field-input font-mono"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={5000}
                    step="any"
                    value={row.load}
                    onChange={(event) => updateRow(row.key, { load: event.target.value })}
                    placeholder="—"
                  />
                </label>
                <label className="field-label">
                  RPE <span className="font-normal">optional</span>
                  <input
                    className="field-input font-mono"
                    type="number"
                    inputMode="decimal"
                    min={1}
                    max={10}
                    step="0.5"
                    value={row.rpe}
                    onChange={(event) => updateRow(row.key, { rpe: event.target.value })}
                    placeholder="—"
                  />
                </label>
                <label className="field-label">
                  Rest (s) <span className="font-normal">optional</span>
                  <input
                    className="field-input font-mono"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={3600}
                    step={1}
                    value={row.restSeconds}
                    onChange={(event) => updateRow(row.key, { restSeconds: event.target.value })}
                    placeholder="—"
                  />
                </label>
              </div>
            </article>
          );
        })}

        <div>
          <Button variant="secondary" onClick={addRow} disabled={exercises.length === 0}>
            <Plus aria-hidden="true" className="size-4" />
            Add exercise
          </Button>
        </div>
      </section>

      <div className="sticky bottom-[74px] z-10 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface/95 p-3 shadow-[var(--shadow)] backdrop-blur md:bottom-4">
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? <Spinner label="Saving routine" className="text-accent-ink" /> : "Save routine"}
        </Button>
        <Link href="/train" className={buttonVariants({ variant: "ghost" })}>
          Cancel
        </Link>
        <p className="ml-auto hidden text-xs text-muted sm:block">
          Routine changes never alter completed workouts.
        </p>
      </div>
    </form>
  );
}
