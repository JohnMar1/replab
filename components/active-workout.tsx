"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  CircleAlert,
  Cloud,
  CloudOff,
  Flag,
  Plus,
  RefreshCw,
  Search,
  Timer,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { CheckInControl } from "@/components/check-in-control";
import { RestTimerBar, useRestTimer } from "@/components/rest-timer";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { exerciseComparableKey } from "@/lib/analytics/engine";
import type { PreviousExerciseReference } from "@/lib/analytics/reference";
import type { CheckInDTO } from "@/lib/context/check-ins";
import type { WorkoutDetail } from "@/lib/workouts/service";
import {
  displayInputFromKg,
  formatSeconds,
  formatSetResult,
  formatTargetSummary,
  kgFromDisplayInput,
  parseInputNumber,
} from "@/lib/workouts/format";
import { clearLocalDraft, readLocalDraft, writeLocalDraft } from "@/lib/workouts/local-draft";
import {
  conventionLabels,
  loadInputLabel,
  metricInputShapes,
  metricLabels,
  setTypeLabels,
} from "@/lib/workouts/metrics";
import { getSetCompletionIssue } from "@/lib/workouts/validation";
import type {
  ExerciseMetric,
  ExerciseSnapshot,
  LoadConvention,
  SetType,
  Units,
} from "@/lib/types";
import { formatDate, formatDateTime } from "@/lib/utils";

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

export interface ExercisePickerOption {
  id: string;
  name: string;
  equipment: string;
  metric: ExerciseMetric;
  convention: LoadConvention | null;
  builtIn: boolean;
}

interface DraftSet {
  id: string;
  setType: SetType;
  targetRepsMin: number | null;
  targetRepsMax: number | null;
  targetLoadKg: number | null;
  targetRpe: number | null;
  targetDurationSeconds: number | null;
  targetDistanceM: number | null;
  load: string;
  reps: string;
  rpe: string;
  duration: string;
  distance: string;
  completedAt: string | null;
  note: string;
  error: string | null;
}

interface DraftExercise {
  id: string;
  exerciseId: string;
  snapshot: ExerciseSnapshot;
  restSeconds: string;
  notes: string;
  sets: DraftSet[];
}

interface DraftWorkout {
  title: string;
  exercises: DraftExercise[];
}

interface PayloadSet {
  id: string;
  setType: SetType;
  targetRepsMin: number | null;
  targetRepsMax: number | null;
  targetLoadKg: number | null;
  targetRpe: number | null;
  targetDurationSeconds: number | null;
  targetDistanceM: number | null;
  actualLoadKg: number | null;
  actualReps: number | null;
  actualRpe: number | null;
  durationSeconds: number | null;
  distanceM: number | null;
  completedAt: string | null;
  note: string | null;
}

interface PayloadExercise {
  id: string;
  exerciseId: string;
  restSeconds: number | null;
  notes: string | null;
  sets: PayloadSet[];
}

interface Payload {
  title: string;
  exercises: PayloadExercise[];
}

interface SerializedDraft {
  valid: boolean;
  error: string | null;
  payload: Payload | null;
  fingerprint: string | null;
}

interface SaveOutcome {
  ok: boolean;
  version?: number;
  error?: string;
  code?: string;
  retryable?: boolean;
}

type SaveStatus = "saved" | "dirty" | "saving" | "error" | "invalid" | "conflict";

type ConflictState = {
  kind: "conflict" | "ended";
  message: string;
} | null;

type EditableSetField = "load" | "reps" | "rpe" | "duration" | "distance" | "setType" | "note";

const SET_TYPES: SetType[] = ["normal", "warmup", "drop", "failure"];
const RESULT_FIELDS: EditableSetField[] = ["load", "reps", "rpe", "duration", "distance"];
const EXERCISE_METRICS: ExerciseMetric[] = [
  "load",
  "reps",
  "weighted_bodyweight",
  "assisted_bodyweight",
  "duration",
  "distance_duration",
  "distance_load",
];
const LOAD_CONVENTIONS: LoadConvention[] = ["total", "per_side", "per_dumbbell"];

/* -------------------------------------------------------------------------- */
/* Local draft validation                                                     */
/* -------------------------------------------------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNullableFiniteNumber(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value));
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isDraftSet(value: unknown): value is DraftSet {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.setType === "string" &&
    (SET_TYPES as string[]).includes(value.setType) &&
    isNullableFiniteNumber(value.targetRepsMin) &&
    isNullableFiniteNumber(value.targetRepsMax) &&
    isNullableFiniteNumber(value.targetLoadKg) &&
    isNullableFiniteNumber(value.targetRpe) &&
    isNullableFiniteNumber(value.targetDurationSeconds) &&
    isNullableFiniteNumber(value.targetDistanceM) &&
    typeof value.load === "string" &&
    typeof value.reps === "string" &&
    typeof value.rpe === "string" &&
    typeof value.duration === "string" &&
    typeof value.distance === "string" &&
    isNullableString(value.completedAt) &&
    typeof value.note === "string" &&
    isNullableString(value.error)
  );
}

function isExerciseSnapshot(value: unknown): value is ExerciseSnapshot {
  if (!isRecord(value)) return false;
  return (
    typeof value.name === "string" &&
    typeof value.equipment === "string" &&
    typeof value.metric === "string" &&
    (EXERCISE_METRICS as string[]).includes(value.metric) &&
    (value.convention === null ||
      (typeof value.convention === "string" &&
        (LOAD_CONVENTIONS as string[]).includes(value.convention)))
  );
}

function isDraftExercise(value: unknown): value is DraftExercise {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.exerciseId === "string" &&
    isExerciseSnapshot(value.snapshot) &&
    typeof value.restSeconds === "string" &&
    typeof value.notes === "string" &&
    Array.isArray(value.sets) &&
    value.sets.every(isDraftSet)
  );
}

function isDraftWorkout(value: unknown): value is DraftWorkout {
  if (!isRecord(value)) return false;
  return (
    typeof value.title === "string" &&
    Array.isArray(value.exercises) &&
    value.exercises.every(isDraftExercise)
  );
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const random = (Math.random() * 16) | 0;
    const value = char === "x" ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

function toDraftSet(set: WorkoutDetail["exercises"][number]["sets"][number], units: Units): DraftSet {
  return {
    id: set.id,
    setType: set.setType,
    targetRepsMin: set.targetRepsMin,
    targetRepsMax: set.targetRepsMax,
    targetLoadKg: set.targetLoadKg,
    targetRpe: set.targetRpe,
    targetDurationSeconds: set.targetDurationSeconds,
    targetDistanceM: set.targetDistanceM,
    load: displayInputFromKg(set.actualLoadKg, units),
    reps: set.actualReps === null ? "" : String(set.actualReps),
    rpe: set.actualRpe === null ? "" : String(set.actualRpe),
    duration: set.durationSeconds === null ? "" : String(set.durationSeconds),
    distance: set.distanceM === null ? "" : String(set.distanceM),
    completedAt: set.completedAt,
    note: set.note ?? "",
    error: null,
  };
}

function draftFromWorkout(workout: WorkoutDetail, units: Units): DraftWorkout {
  return {
    title: workout.title,
    exercises: workout.exercises.map((exercise) => ({
      id: exercise.id,
      exerciseId: exercise.exerciseId ?? "",
      snapshot: exercise.snapshot,
      restSeconds: exercise.restSeconds === null ? "" : String(exercise.restSeconds),
      notes: exercise.notes ?? "",
      sets: exercise.sets.map((set) => toDraftSet(set, units)),
    })),
  };
}

function isBlank(raw: string): boolean {
  return raw.trim() === "";
}

function isParsableNumber(raw: string): boolean {
  return isBlank(raw) || Number.isFinite(Number(raw));
}

function trimNote(raw: string): string | null {
  const value = raw.trim();
  return value === "" ? null : value;
}

function serializeDraft(draft: DraftWorkout, units: Units): SerializedDraft {
  const title = draft.title.trim();
  if (title === "") {
    return { valid: false, error: "Give the workout a title before saving.", payload: null, fingerprint: null };
  }
  if (title.length > 80) {
    return { valid: false, error: "Title must be 80 characters or fewer.", payload: null, fingerprint: null };
  }

  const exercises: PayloadExercise[] = [];

  for (const [exerciseIndex, exercise] of draft.exercises.entries()) {
    const label = exercise.snapshot.name || `Exercise ${exerciseIndex + 1}`;

    let restSeconds: number | null = null;
    if (!isParsableNumber(exercise.restSeconds)) {
      return {
        valid: false,
        error: `${label}: rest time must be a number of seconds.`,
        payload: null,
        fingerprint: null,
      };
    }
    if (!isBlank(exercise.restSeconds)) {
      const parsedRest = Number(exercise.restSeconds);
      if (!Number.isInteger(parsedRest) || parsedRest < 0 || parsedRest > 3600) {
        return {
          valid: false,
          error: `${label}: rest time must be a whole number of seconds between 0 and 3600.`,
          payload: null,
          fingerprint: null,
        };
      }
      restSeconds = parsedRest;
    }

    const sets: PayloadSet[] = [];
    for (const [setIndex, set] of exercise.sets.entries()) {
      const numericFields: [string, string][] = [
        ["load", set.load],
        ["reps", set.reps],
        ["RPE", set.rpe],
        ["duration", set.duration],
        ["distance", set.distance],
      ];
      for (const [fieldName, raw] of numericFields) {
        if (!isParsableNumber(raw)) {
          return {
            valid: false,
            error: `${label} set ${setIndex + 1}: ${fieldName} must be a number or left blank.`,
            payload: null,
            fingerprint: null,
          };
        }
      }

      sets.push({
        id: set.id,
        setType: set.setType,
        targetRepsMin: set.targetRepsMin,
        targetRepsMax: set.targetRepsMax,
        targetLoadKg: set.targetLoadKg,
        targetRpe: set.targetRpe,
        targetDurationSeconds: set.targetDurationSeconds,
        targetDistanceM: set.targetDistanceM,
        actualLoadKg: kgFromDisplayInput(set.load, units),
        actualReps: parseInputNumber(set.reps),
        actualRpe: parseInputNumber(set.rpe),
        durationSeconds: parseInputNumber(set.duration),
        distanceM: parseInputNumber(set.distance),
        completedAt: set.completedAt,
        note: trimNote(set.note),
      });
    }

    exercises.push({
      id: exercise.id,
      exerciseId: exercise.exerciseId,
      restSeconds,
      notes: trimNote(exercise.notes),
      sets,
    });
  }

  const payload: Payload = { title, exercises };
  return { valid: true, error: null, payload, fingerprint: JSON.stringify(payload) };
}

function setIssue(metric: ExerciseMetric, set: DraftSet, units: Units): string | null {
  const hasInvalidRaw =
    !isParsableNumber(set.load) ||
    !isParsableNumber(set.reps) ||
    !isParsableNumber(set.rpe) ||
    !isParsableNumber(set.duration) ||
    !isParsableNumber(set.distance);
  if (hasInvalidRaw) return "Fix the highlighted numbers before completing this set.";
  return getSetCompletionIssue(metric, {
    actualLoadKg: kgFromDisplayInput(set.load, units),
    actualReps: parseInputNumber(set.reps),
    actualRpe: parseInputNumber(set.rpe),
    durationSeconds: parseInputNumber(set.duration),
    distanceM: parseInputNumber(set.distance),
  });
}

function createDraftExercise(option: ExercisePickerOption): DraftExercise {
  const sets: DraftSet[] = Array.from({ length: 3 }, () => ({
    id: newId(),
    setType: "normal" as SetType,
    targetRepsMin: null,
    targetRepsMax: null,
    targetLoadKg: null,
    targetRpe: null,
    targetDurationSeconds: null,
    targetDistanceM: null,
    load: "",
    reps: "",
    rpe: "",
    duration: "",
    distance: "",
    completedAt: null,
    note: "",
    error: null,
  }));
  return {
    id: newId(),
    exerciseId: option.id,
    snapshot: {
      name: option.name,
      equipment: option.equipment,
      metric: option.metric,
      convention: option.convention,
    },
    restSeconds: "",
    notes: "",
    sets,
  };
}

function isBlankSetResult(set: DraftSet): boolean {
  return [set.load, set.reps, set.rpe, set.duration, set.distance].every(isBlank);
}

function canApplyPreviousToSet(set: DraftSet): boolean {
  return set.completedAt === null && set.setType === "normal" && isBlankSetResult(set);
}

/**
 * Fills empty normal set rows with the previous comparable session's working-set
 * values as editable draft hints. Never marks a set complete or overwrites typed data.
 */
function applyPreviousSets(
  exercise: DraftExercise,
  previous: PreviousExerciseReference,
  units: Units,
): { sets: DraftSet[]; applied: number } {
  const shape = metricInputShapes[exercise.snapshot.metric];
  let sourceIndex = 0;
  let applied = 0;
  const sets = exercise.sets.map((set) => {
    const source = previous.sets[sourceIndex];
    if (!canApplyPreviousToSet(set) || !source) return set;

    const patch: Partial<DraftSet> = {};
    if (shape.loadKind !== "none" && source.actualLoadKg !== null) {
      patch.load = displayInputFromKg(source.actualLoadKg, units);
    }
    if (shape.showReps && source.actualReps !== null) patch.reps = String(source.actualReps);
    if (shape.showDuration && source.durationSeconds !== null) {
      patch.duration = String(source.durationSeconds);
    }
    if (shape.showDistance && source.distanceM !== null) patch.distance = String(source.distanceM);

    if (Object.keys(patch).length === 0) return set;
    sourceIndex += 1;
    applied += 1;
    return { ...set, ...patch, error: null };
  });
  return { sets, applied };
}

/* -------------------------------------------------------------------------- */
/* Small fields                                                               */
/* -------------------------------------------------------------------------- */

function MetricField({
  label,
  value,
  placeholder,
  step,
  inputMode = "decimal",
  disabled = false,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  step?: string;
  inputMode?: "decimal" | "numeric";
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <label className="grid min-w-0 gap-0.5">
      <span className="text-[0.7rem] font-semibold uppercase tracking-wide text-muted">
        {label}
      </span>
      <input
        className="field-input h-12 px-2.5 font-mono text-base disabled:opacity-40"
        type="number"
        inputMode={inputMode}
        step={step}
        value={value}
        disabled={disabled}
        placeholder={placeholder ?? "—"}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

/* -------------------------------------------------------------------------- */
/* Set row                                                                    */
/* -------------------------------------------------------------------------- */

function SetRow({
  set,
  index,
  tone,
  units,
  noteOpen,
  canRemove,
  onField,
  onToggleComplete,
  onRemove,
  onToggleNote,
}: {
  set: DraftSet;
  index: number;
  tone: ExerciseMetric;
  units: Units;
  noteOpen: boolean;
  canRemove: boolean;
  onField: (field: EditableSetField, value: string) => void;
  onToggleComplete: () => void;
  onRemove: () => void;
  onToggleNote: () => void;
}) {
  const shape = metricInputShapes[tone];
  const completed = set.completedAt !== null;
  const targetText = formatTargetSummary(set, units);

  return (
    <li
      className={
        "rounded-lg border p-3 transition-colors " +
        (completed ? "border-accent/50 bg-accent-soft/40" : "border-line bg-bg")
      }
    >
      <div className="flex flex-wrap items-start gap-x-2 gap-y-1.5">
        <div className="flex items-center gap-1.5 pt-4">
          <span
            className={
              "grid size-8 place-items-center rounded-md border font-mono text-sm font-bold " +
              (completed
                ? "border-accent/40 bg-accent text-accent-ink"
                : "border-line bg-surface-2 text-muted")
            }
          >
            {index + 1}
          </span>
        </div>

        <div className="order-2 ml-auto flex items-center gap-1 pt-3 lg:order-3 lg:ml-0">
          <Button
            type="button"
            variant={completed ? "primary" : "secondary"}
            size="icon"
            aria-label={completed ? `Mark set ${index + 1} incomplete` : `Mark set ${index + 1} complete`}
            title={completed ? "Completed — tap to reopen" : "Mark set complete"}
            onClick={onToggleComplete}
          >
            {completed ? (
              <CheckCircle2 aria-hidden="true" className="size-5" />
            ) : (
              <Circle aria-hidden="true" className="size-5" />
            )}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove set ${index + 1}`}
            title={canRemove ? "Remove set" : "An exercise needs at least one set"}
            disabled={!canRemove}
            onClick={onRemove}
            className="size-9 text-muted hover:text-danger"
          >
            <X aria-hidden="true" className="size-4" />
          </Button>
        </div>

        <div className="order-3 grid w-full min-w-0 grid-cols-2 gap-2 sm:grid-cols-4 lg:order-2 lg:w-auto lg:flex-1 lg:basis-0">
          <label className="grid min-w-0 gap-0.5">
            <span className="text-[0.7rem] font-semibold uppercase tracking-wide text-muted">Type</span>
            <select
              className="field-input h-12 px-2 text-base"
              value={set.setType}
              aria-label={`Set ${index + 1} type`}
              onChange={(event) => onField("setType", event.target.value)}
            >
              {SET_TYPES.map((type) => (
                <option key={type} value={type}>
                  {setTypeLabels[type]}
                </option>
              ))}
            </select>
          </label>

          {shape.loadKind !== "none" ? (
            <MetricField
              label={loadInputLabel(shape.loadKind, units)}
              value={set.load}
              onChange={(value) => onField("load", value)}
            />
          ) : null}

          {shape.showReps ? (
            <MetricField
              label="Reps"
              value={set.reps}
              inputMode="numeric"
              onChange={(value) => onField("reps", value)}
            />
          ) : null}

          {shape.showDuration ? (
            <MetricField
              label="Seconds"
              value={set.duration}
              inputMode="numeric"
              onChange={(value) => onField("duration", value)}
            />
          ) : null}

          {shape.showDistance ? (
            <MetricField
              label="Distance (m)"
              value={set.distance}
              onChange={(value) => onField("distance", value)}
            />
          ) : null}

          <MetricField label="RPE" value={set.rpe} onChange={(value) => onField("rpe", value)} />
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 pl-10 text-xs text-muted">
        {targetText ? <span>Target: {targetText}</span> : null}
        {completed && set.completedAt ? (
          <span className="font-semibold text-accent">
            <Check aria-hidden="true" className="mr-1 inline size-3.5" />
            Logged
          </span>
        ) : (
          <span>Draft</span>
        )}
        <button
          type="button"
          className="ml-auto inline-flex min-h-6 items-center px-1 text-xs font-semibold text-muted underline-offset-4 hover:text-ink hover:underline"
          aria-expanded={noteOpen || set.note !== ""}
          onClick={onToggleNote}
        >
          {set.note ? "Note added" : "Add note"}
        </button>
      </div>

      {noteOpen || set.note !== "" ? (
        <div className="mt-2 pl-9">
          <input
            className="field-input h-10 text-sm"
            aria-label={`Set ${index + 1} note`}
            maxLength={300}
            placeholder="Set note (optional)"
            value={set.note}
            onChange={(event) => onField("note", event.target.value)}
          />
        </div>
      ) : null}

      {set.error ? (
        <p role="alert" className="mt-2 flex items-start gap-1.5 pl-9 text-xs font-medium text-danger">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          {set.error}
        </p>
      ) : null}
    </li>
  );
}

/* -------------------------------------------------------------------------- */
/* Exercise card                                                              */
/* -------------------------------------------------------------------------- */

function ExerciseCard({
  exercise,
  index,
  count,
  units,
  noteOpen,
  removeConfirm,
  previous,
  onApplyPrevious,
  onStartRest,
  onUpdate,
  onMove,
  onReplace,
  onRequestRemove,
  onCancelRemove,
  onRemove,
  onAddSet,
  onSetField,
  onToggleComplete,
  onRemoveSet,
  onToggleNote,
}: {
  exercise: DraftExercise;
  index: number;
  count: number;
  units: Units;
  noteOpen: Record<string, boolean>;
  removeConfirm: boolean;
  previous: PreviousExerciseReference | null;
  onApplyPrevious: () => void;
  onStartRest?: () => void;
  onUpdate: (patch: Partial<DraftExercise>) => void;
  onMove: (direction: -1 | 1) => void;
  onReplace: () => void;
  onRequestRemove: () => void;
  onCancelRemove: () => void;
  onRemove: () => void;
  onAddSet: () => void;
  onSetField: (setId: string, field: EditableSetField, value: string) => void;
  onToggleComplete: (setId: string) => void;
  onRemoveSet: (setId: string) => void;
  onToggleNote: (setId: string) => void;
}) {
  const { snapshot } = exercise;
  const convention = conventionLabels[snapshot.convention as LoadConvention] ?? null;
  const completedCount = exercise.sets.filter((set) => set.completedAt !== null).length;
  const canApplyPrevious =
    previous !== null &&
    previous.sets.length > 0 &&
    exercise.sets.some(canApplyPreviousToSet);

  return (
    <article className="surface-card overflow-hidden">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line bg-surface-2/40 px-4 py-3.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-muted">#{index + 1}</span>
            <h3 className="text-base font-bold tracking-tight">{snapshot.name}</h3>
            <span className="rounded-full border border-line bg-bg px-2 py-0.5 text-[0.66rem] font-semibold text-muted">
              {snapshot.equipment}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted">
            {metricLabels[snapshot.metric] ?? snapshot.metric}
            {convention ? ` · ${convention}` : ""}
            {" · "}
            <span className="font-mono">
              {completedCount}/{exercise.sets.length} sets complete
            </span>
          </p>
        </div>

        <div className="flex items-center gap-0.5">
          {onStartRest ? (
            <Button
              type="button"
              variant="secondary"
              size="icon"
              className="size-9"
              aria-label={`Start rest timer for ${snapshot.name}`}
              title={`Start rest timer (${exercise.restSeconds} s)`}
              onClick={onStartRest}
            >
              <Timer aria-hidden="true" className="size-4" />
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-9"
            aria-label="Move exercise up"
            disabled={index === 0}
            onClick={() => onMove(-1)}
          >
            <ArrowUp aria-hidden="true" className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-9"
            aria-label="Move exercise down"
            disabled={index === count - 1}
            onClick={() => onMove(1)}
          >
            <ArrowDown aria-hidden="true" className="size-4" />
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onReplace}>
            Replace
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-9 text-muted hover:text-danger"
            aria-label="Remove exercise"
            onClick={onRequestRemove}
          >
            <Trash2 aria-hidden="true" className="size-4" />
          </Button>
        </div>
      </header>

      {removeConfirm ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-danger/30 bg-danger/10 px-4 py-3 text-sm">
          <span className="font-semibold text-danger">Remove {snapshot.name} from this workout?</span>
          <div className="ml-auto flex gap-2">
            <Button type="button" variant="danger" size="sm" onClick={onRemove}>
              Remove
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={onCancelRemove}>
              Keep
            </Button>
          </div>
        </div>
      ) : null}

      <div className="grid gap-3 px-4 py-3.5">
        {previous ? (
          <div className="rounded-lg border border-line bg-bg px-3 py-2 text-xs leading-relaxed text-muted">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="min-w-0 font-semibold text-ink">
                Last time · {formatDate(previous.date, previous.timezone)} · {previous.workoutTitle}
              </p>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-9 shrink-0"
                aria-label="Apply last time to empty sets"
                disabled={!canApplyPrevious}
                onClick={onApplyPrevious}
              >
                Apply last time
              </Button>
            </div>
            <p className="mt-0.5 break-words font-mono text-[0.7rem] text-ink">
              {previous.sets
                .slice(0, 5)
                .map((set) => formatSetResult(set, snapshot, units))
                .join(" · ")}
              {previous.sets.length > 5 ? ` · +${previous.sets.length - 5} more sets` : ""}
            </p>
            <p className="mt-0.5 text-[0.66rem]">
              Read-only reference from completed working sets; not counted as this session&apos;s
              results. Applying fills only empty normal set rows and never marks them complete.
            </p>
          </div>
        ) : null}

        <div className="grid gap-2 sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)]">
          <MetricField
            label="Rest after set (sec)"
            value={exercise.restSeconds}
            inputMode="numeric"
            placeholder="Off"
            onChange={(value) => onUpdate({ restSeconds: value })}
          />
          <label className="grid min-w-0 gap-0.5">
            <span className="text-[0.64rem] font-semibold uppercase tracking-wide text-muted">
              Exercise note
            </span>
            <input
              className="field-input h-11 text-sm"
              maxLength={500}
              placeholder="Cue, setup or how it felt (optional)"
              value={exercise.notes}
              onChange={(event) => onUpdate({ notes: event.target.value })}
            />
          </label>
        </div>

        <ol className="grid gap-2">
          {exercise.sets.map((set, setIndex) => (
            <SetRow
              key={set.id}
              set={set}
              index={setIndex}
              tone={snapshot.metric}
              units={units}
              noteOpen={Boolean(noteOpen[set.id])}
              canRemove={exercise.sets.length > 1}
              onField={(field, value) => onSetField(set.id, field, value)}
              onToggleComplete={() => onToggleComplete(set.id)}
              onRemove={() => onRemoveSet(set.id)}
              onToggleNote={() => onToggleNote(set.id)}
            />
          ))}
        </ol>

        <div>
          <Button type="button" variant="secondary" size="sm" onClick={onAddSet}>
            <Plus aria-hidden="true" className="size-4" />
            Add set
          </Button>
        </div>
      </div>
    </article>
  );
}

/* -------------------------------------------------------------------------- */
/* Active workout                                                             */
/* -------------------------------------------------------------------------- */

export function ActiveWorkout({
  workout,
  initialCheckIn,
  units,
  exerciseOptions,
  autoOpenCheckIn = false,
  mode = "active",
  previousReferences = {},
}: {
  workout: WorkoutDetail;
  initialCheckIn: CheckInDTO | null;
  units: Units;
  exerciseOptions: ExercisePickerOption[];
  autoOpenCheckIn?: boolean;
  mode?: "active" | "edit";
  /** Read-only hints keyed by comparable exercise key; never saved as results. */
  previousReferences?: Record<string, PreviousExerciseReference>;
}) {
  const workoutId = workout.id;
  const isEditMode = mode === "edit";
  const saveEndpoint = isEditMode ? `/api/workouts/${workoutId}/edit` : `/api/workouts/${workoutId}`;
  const [draft, setDraft] = useState<DraftWorkout>(() => draftFromWorkout(workout, units));
  const serialized = useMemo(() => serializeDraft(draft, units), [draft, units]);

  const [savedFingerprint, setSavedFingerprint] = useState<string>(serialized.fingerprint ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [failure, setFailure] = useState<{ fingerprint: string; message: string } | null>(null);
  const [conflict, setConflict] = useState<ConflictState>(null);
  const [conflictError, setConflictError] = useState<string | null>(null);
  const [resolvingConflict, setResolvingConflict] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const router = useRouter();

  const [noteOpen, setNoteOpen] = useState<Record<string, boolean>>({});
  const [removeConfirmId, setRemoveConfirmId] = useState<string | null>(null);

  const [pickerMode, setPickerMode] = useState<"add" | { replaceId: string } | null>(null);
  const [pickerSearch, setPickerSearch] = useState("");

  const [finishOpen, setFinishOpen] = useState(false);
  const [finishBusy, setFinishBusy] = useState(false);
  const [finishError, setFinishError] = useState<string | null>(null);

  const [abandonOpen, setAbandonOpen] = useState(false);
  const [abandonAck, setAbandonAck] = useState(false);
  const [abandonBusy, setAbandonBusy] = useState(false);
  const [abandonError, setAbandonError] = useState<string | null>(null);
  const [leavingEdit, setLeavingEdit] = useState(false);
  const [offline, setOffline] = useState(false);
  const [recoveryChecked, setRecoveryChecked] = useState(false);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);

  const restTimer = useRestTimer(workoutId);

  /* ----------------------------- save refs ------------------------------- */

  const serializedRef = useRef(serialized);
  const savedFingerprintRef = useRef<string>(serialized.fingerprint ?? "");
  const serverVersionRef = useRef<number>(workout.version);
  const pendingRef = useRef<{ mutationId: string; fingerprint: string; payload: Payload } | null>(null);
  const savingRef = useRef(false);
  const inflightPromiseRef = useRef<Promise<SaveOutcome> | null>(null);
  const timerRef = useRef<number | null>(null);
  const conflictRef = useRef<ConflictState>(null);
  const failureRef = useRef<{ fingerprint: string; message: string } | null>(null);
  const runAutoSaveRef = useRef<() => Promise<SaveOutcome>>(async () => ({ ok: false }));

  const unsaved = serialized.fingerprint !== savedFingerprint;
  const currentFailure =
    unsaved && failure && failure.fingerprint === serialized.fingerprint ? failure : null;
  const saveStatus: SaveStatus = conflict
    ? "conflict"
    : !serialized.valid
      ? "invalid"
      : isSaving
        ? "saving"
        : currentFailure
          ? "error"
          : unsaved
            ? "dirty"
            : "saved";
  const saveError = conflict
    ? conflict.message
    : !serialized.valid
      ? serialized.error
      : currentFailure?.message ?? null;

  /* --------------------------- save functions ---------------------------- */

  function markFailure(next: { fingerprint: string; message: string } | null) {
    failureRef.current = next;
    setFailure(next);
  }

  function markConflict(next: ConflictState) {
    if (next) clearStoredDraft();
    conflictRef.current = next;
    setConflict(next);
  }

  function clearStoredDraft() {
    try {
      clearLocalDraft(window.localStorage, workoutId);
    } catch {
      // Local storage can be unavailable; the in-memory session still works.
    }
  }

  function clearTimer() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  function scheduleSave(delay: number) {
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void runAutoSaveRef.current();
    }, delay);
  }

  async function performOneSave(): Promise<SaveOutcome> {
    const current = serializedRef.current;
    if (!current.valid || !current.payload || !current.fingerprint) {
      return { ok: false, error: current.error ?? "Invalid workout." };
    }
    if (conflictRef.current) {
      return { ok: false, code: "conflict", error: "Resolve the sync conflict first." };
    }
    if (current.fingerprint === savedFingerprintRef.current) {
      return { ok: true, version: serverVersionRef.current };
    }

    let pending = pendingRef.current;
    if (!pending || pending.fingerprint !== current.fingerprint) {
      pending = { mutationId: newId(), fingerprint: current.fingerprint, payload: current.payload };
      pendingRef.current = pending;
    }
    const activePending = pending;

    markFailure(null);

    let response: Response;
    try {
      response = await fetch(saveEndpoint, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...activePending.payload,
          version: serverVersionRef.current,
          mutationId: activePending.mutationId,
        }),
      });
    } catch {
      const message =
        "Couldn't reach the server. Your latest changes are not saved yet — check your connection and retry.";
      markFailure({ fingerprint: activePending.fingerprint, message });
      return { ok: false, error: message, retryable: true };
    }

    const data = (await response.json().catch(() => null)) as {
      ok?: boolean;
      error?: string;
      code?: string;
      version?: number;
      workout?: WorkoutDetail;
    } | null;

    if (response.ok && data?.ok) {
      const nextVersion =
        typeof data.version === "number"
          ? data.version
          : typeof data.workout?.version === "number"
            ? data.workout.version
            : serverVersionRef.current + 1;
      serverVersionRef.current = nextVersion;
      savedFingerprintRef.current = activePending.fingerprint;
      pendingRef.current = null;
      setSavedFingerprint(activePending.fingerprint);
      markFailure(null);

      const latest = serializedRef.current;
      if (
        latest.valid &&
        latest.fingerprint &&
        latest.fingerprint !== savedFingerprintRef.current &&
        !conflictRef.current
      ) {
        scheduleSave(350);
      }
      return { ok: true, version: nextVersion };
    }

    if (response.status === 401) {
      const message =
        "Your session has expired. Sign in again — your unsaved changes are still on this page.";
      markFailure({ fingerprint: activePending.fingerprint, message });
      return { ok: false, error: message };
    }

    if (response.status === 409) {
      const message = data?.error ?? "This workout was updated in another session.";
      clearTimer();
      markConflict({
        kind: data?.code === "not_active" ? "ended" : "conflict",
        message,
      });
      return { ok: false, code: data?.code ?? "conflict", error: message };
    }

    if (response.status === 400) {
      const message = data?.error ?? "Some values could not be saved. Check the workout and try again.";
      markFailure({ fingerprint: activePending.fingerprint, message });
      return { ok: false, code: "validation", error: message };
    }

    const message =
      response.status === 404
        ? "This workout no longer exists."
        : "Save failed. Your changes are not saved yet — please retry.";
    markFailure({ fingerprint: activePending.fingerprint, message });
    return { ok: false, error: message, retryable: response.status >= 500 };
  }

  function startSave(): Promise<SaveOutcome> {
    if (inflightPromiseRef.current) return inflightPromiseRef.current;
    savingRef.current = true;
    setIsSaving(true);
    const promise = performOneSave().finally(() => {
      savingRef.current = false;
      inflightPromiseRef.current = null;
      setIsSaving(false);
    });
    inflightPromiseRef.current = promise;
    return promise;
  }

  async function runAutoSave(): Promise<SaveOutcome> {
    if (conflictRef.current) return { ok: false, code: "conflict" };
    if (inflightPromiseRef.current) return inflightPromiseRef.current;
    const current = serializedRef.current;
    if (!current.valid || !current.payload || !current.fingerprint) {
      return { ok: false, error: current.error ?? "Invalid workout." };
    }
    if (current.fingerprint === savedFingerprintRef.current) {
      return { ok: true, version: serverVersionRef.current };
    }
    return startSave();
  }

  async function flushSave(): Promise<SaveOutcome> {
    clearTimer();
    if (conflictRef.current) {
      return { ok: false, code: "conflict", error: conflictRef.current.message };
    }
    for (let attempt = 0; attempt < 6; attempt += 1) {
      if (inflightPromiseRef.current) {
        const outcome = await inflightPromiseRef.current;
        if (!outcome.ok) return outcome;
        continue;
      }
      const current = serializedRef.current;
      if (!current.valid || !current.payload || !current.fingerprint) {
        return { ok: false, error: current.error ?? "Check the highlighted values before saving." };
      }
      if (current.fingerprint === savedFingerprintRef.current) {
        return { ok: true, version: serverVersionRef.current };
      }
      const outcome = await startSave();
      if (!outcome.ok) return outcome;
    }
    if (serializedRef.current.fingerprint === savedFingerprintRef.current) {
      return { ok: true, version: serverVersionRef.current };
    }
    return { ok: false, error: "Couldn't save your latest changes yet. Please retry." };
  }

  /* ------------------------------ effects -------------------------------- */

  useEffect(() => {
    serializedRef.current = serialized;
  }, [serialized]);

  useEffect(() => {
    runAutoSaveRef.current = runAutoSave;
  });

  // Strip the one-time ?checkin=1 flag once the initial sheet has been offered.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (url.searchParams.has("checkin")) {
      url.searchParams.delete("checkin");
      window.history.replaceState({}, "", url.pathname + url.search);
    }
  }, []);

  // Look for an unsaved draft from this device once after mount. A draft from
  // an older server version is discarded; a matching one restores the local
  // edits and then saves (or retries) through the normal autosave path.
  useEffect(() => {
    let cancelled = false;
    const initialSerialized = serializeDraft(draftFromWorkout(workout, units), units);
    const timeout = window.setTimeout(() => {
      if (cancelled) return;
      setOffline(window.navigator.onLine === false);
      try {
        const stored = readLocalDraft<DraftWorkout>(window.localStorage, workoutId, {
          validate: isDraftWorkout,
        });
        if (stored) {
          if (stored.baseVersion !== workout.version) {
            clearLocalDraft(window.localStorage, workoutId);
            setDraftNotice(
              "A local draft from an earlier version was discarded because this workout changed elsewhere.",
            );
          } else {
            const storedSerialized = serializeDraft(stored.draft, units);
            if (
              !storedSerialized.valid ||
              !storedSerialized.fingerprint ||
              storedSerialized.fingerprint === initialSerialized.fingerprint
            ) {
              clearLocalDraft(window.localStorage, workoutId);
            } else {
              setDraft(stored.draft);
              setDraftNotice(
                `Unsaved changes from this device were restored (${formatDateTime(stored.savedAt, workout.timezone)}) and will save when the connection is available.`,
              );
            }
          }
        }
      } catch {
        // Private modes or disabled storage: continue without local recovery.
      }
      setRecoveryChecked(true);
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
    // Initial recovery only runs once per mounted workout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workoutId]);

  // Track connectivity for the offline banner and browser status.
  useEffect(() => {
    const update = () => setOffline(window.navigator.onLine === false);
    const timeout = window.setTimeout(update, 0);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  // Keep the latest unsaved valid draft on this device until it is saved,
  // discarded or superseded by a sync conflict.
  useEffect(() => {
    if (!recoveryChecked || conflict !== null) return;
    if (!serialized.valid || !serialized.fingerprint) return;
    try {
      if (serialized.fingerprint === savedFingerprint) {
        clearLocalDraft(window.localStorage, workoutId);
        return;
      }
      writeLocalDraft(window.localStorage, workoutId, {
        baseVersion: serverVersionRef.current,
        fingerprint: serialized.fingerprint,
        draft,
      });
    } catch {
      // Storage failures never block in-memory autosave.
    }
  }, [
    recoveryChecked,
    conflict,
    serialized.valid,
    serialized.fingerprint,
    savedFingerprint,
    draft,
    workoutId,
  ]);

  // Elapsed session clock (active sessions only).
  useEffect(() => {
    if (isEditMode) return;
    const startedAt = new Date(workout.startAt).getTime();
    const update = () => {
      setElapsedSeconds(Math.max(0, Math.round((Date.now() - startedAt) / 1000)));
    };
    const initial = window.setTimeout(update, 0);
    const interval = window.setInterval(update, 1000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
    };
  }, [isEditMode, workout.startAt]);

  // Autosave debounce whenever the serialized draft changes.
  useEffect(() => {
    if (conflict !== null) {
      clearTimer();
      return;
    }
    if (!serialized.valid) {
      clearTimer();
      return;
    }
    if (serialized.fingerprint === savedFingerprint) {
      pendingRef.current = null;
      clearTimer();
      return;
    }
    if (savingRef.current || inflightPromiseRef.current) return;
    const failed = failureRef.current;
    if (failed && failed.fingerprint === serialized.fingerprint) {
      // Same payload that just failed: wait for Retry or an edit.
      return;
    }
    scheduleSave(650);
    return () => {
      clearTimer();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serialized.fingerprint, serialized.valid, savedFingerprint, conflict]);

  // Warn before leaving with unsaved local changes.
  useEffect(() => {
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      const current = serializedRef.current;
      const dirty = current.fingerprint !== savedFingerprintRef.current;
      const failed = failureRef.current;
      if (dirty || savingRef.current || (failed && failed.fingerprint === current.fingerprint)) {
        event.preventDefault();
        event.returnValue = "";
      }
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, []);

  // Retry automatically when connectivity returns after a failed save.
  useEffect(() => {
    function handleOnline() {
      const failed = failureRef.current;
      if (
        failed &&
        failed.fingerprint === serializedRef.current.fingerprint &&
        !conflictRef.current
      ) {
        void runAutoSaveRef.current();
      }
    }
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, []);

  useEffect(() => {
    return () => clearTimer();
  }, []);

  /* ---------------------------- draft editing ---------------------------- */

  function updateExercise(exerciseId: string, patch: Partial<DraftExercise>) {
    setDraft((current) => ({
      ...current,
      exercises: current.exercises.map((exercise) =>
        exercise.id === exerciseId ? { ...exercise, ...patch } : exercise,
      ),
    }));
  }

  function moveExercise(exerciseId: string, direction: -1 | 1) {
    setDraft((current) => {
      const index = current.exercises.findIndex((exercise) => exercise.id === exerciseId);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= current.exercises.length) return current;
      const next = [...current.exercises];
      [next[index], next[target]] = [next[target], next[index]];
      return { ...current, exercises: next };
    });
  }

  function removeExercise(exerciseId: string) {
    setDraft((current) => ({
      ...current,
      exercises: current.exercises.filter((exercise) => exercise.id !== exerciseId),
    }));
    setRemoveConfirmId(null);
  }

  function replaceExercise(exerciseId: string, option: ExercisePickerOption) {
    setDraft((current) => ({
      ...current,
      exercises: current.exercises.map((exercise) => {
        if (exercise.id !== exerciseId) return exercise;
        // Metric may change, so previously completed sets reopen with the new snapshot.
        const nextSnapshot: ExerciseSnapshot = {
          name: option.name,
          equipment: option.equipment,
          metric: option.metric,
          convention: option.convention,
        };
        return {
          ...exercise,
          exerciseId: option.id,
          snapshot: nextSnapshot,
          sets: exercise.sets.map((set) => ({
            ...set,
            completedAt: null,
            error: null,
            load: "",
            reps: "",
            rpe: "",
            duration: "",
            distance: "",
          })),
        };
      }),
    }));
  }

  function addExercise(option: ExercisePickerOption) {
    setDraft((current) => ({
      ...current,
      exercises: [...current.exercises, createDraftExercise(option)],
    }));
  }

  function addSet(exerciseId: string) {
    setDraft((current) => ({
      ...current,
      exercises: current.exercises.map((exercise) => {
        if (exercise.id !== exerciseId) return exercise;
        const last = exercise.sets[exercise.sets.length - 1];
        const nextSet: DraftSet = {
          id: newId(),
          setType: "normal",
          targetRepsMin: last?.targetRepsMin ?? null,
          targetRepsMax: last?.targetRepsMax ?? null,
          targetLoadKg: last?.targetLoadKg ?? null,
          targetRpe: last?.targetRpe ?? null,
          targetDurationSeconds: last?.targetDurationSeconds ?? null,
          targetDistanceM: last?.targetDistanceM ?? null,
          load: "",
          reps: "",
          rpe: "",
          duration: "",
          distance: "",
          completedAt: null,
          note: "",
          error: null,
        };
        return { ...exercise, sets: [...exercise.sets, nextSet] };
      }),
    }));
  }

  function removeSet(exerciseId: string, setId: string) {
    setDraft((current) => ({
      ...current,
      exercises: current.exercises.map((exercise) => {
        if (exercise.id !== exerciseId || exercise.sets.length <= 1) return exercise;
        return { ...exercise, sets: exercise.sets.filter((set) => set.id !== setId) };
      }),
    }));
  }

  function updateSetField(exerciseId: string, setId: string, field: EditableSetField, value: string) {
    setDraft((current) => ({
      ...current,
      exercises: current.exercises.map((exercise) => {
        if (exercise.id !== exerciseId) return exercise;
        return {
          ...exercise,
          sets: exercise.sets.map((set) => {
            if (set.id !== setId) return set;
            const next = { ...set, [field]: value } as DraftSet;
            if (field === "setType" || field === "note") return next;
            if (!RESULT_FIELDS.includes(field)) return next;
            if (next.completedAt !== null) {
              const issue = setIssue(exercise.snapshot.metric, next, units);
              if (issue) {
                return { ...next, completedAt: null, error: issue };
              }
              return { ...next, error: null };
            }
            if (next.error !== null && RESULT_FIELDS.includes(field)) {
              next.error = null;
            }
            return next;
          }),
        };
      }),
    }));
  }

  function toggleSetComplete(exerciseId: string, setId: string) {
    const exercise = draft.exercises.find((item) => item.id === exerciseId);
    const set = exercise?.sets.find((item) => item.id === setId);
    if (!exercise || !set) return;

    if (set.completedAt !== null) {
      setDraft((current) => ({
        ...current,
        exercises: current.exercises.map((item) =>
          item.id !== exerciseId
            ? item
            : {
                ...item,
                sets: item.sets.map((row) =>
                  row.id !== setId ? row : { ...row, completedAt: null, error: null },
                ),
              },
        ),
      }));
      return;
    }

    const issue = setIssue(exercise.snapshot.metric, set, units);
    if (issue) {
      setDraft((current) => ({
        ...current,
        exercises: current.exercises.map((item) =>
          item.id !== exerciseId
            ? item
            : {
                ...item,
                sets: item.sets.map((row) => (row.id === setId ? { ...row, error: issue } : row)),
              },
        ),
      }));
      return;
    }

    const completedAt = new Date().toISOString();
    setDraft((current) => ({
      ...current,
      exercises: current.exercises.map((item) =>
        item.id !== exerciseId
          ? item
          : {
              ...item,
              sets: item.sets.map((row) =>
                row.id === setId ? { ...row, completedAt, error: null } : row,
              ),
            },
      ),
    }));

    const restSeconds = exercise.restSeconds.trim() === "" ? null : Number(exercise.restSeconds);
    if (!isEditMode && restSeconds !== null && Number.isFinite(restSeconds) && restSeconds > 0) {
      restTimer.start(restSeconds);
    }
  }

  function toggleNote(setId: string) {
    setNoteOpen((current) => ({ ...current, [setId]: !current[setId] }));
  }

  function applyPreviousForExercise(exerciseId: string) {
    const exercise = draft.exercises.find((item) => item.id === exerciseId);
    if (!exercise) return;
    const previous = previousReferences[exerciseComparableKey(exercise)] ?? null;
    if (!previous) return;
    const { sets, applied } = applyPreviousSets(exercise, previous, units);
    if (applied === 0) {
      setDraftNotice("No empty normal set rows to fill from last time.");
      return;
    }
    setDraft((current) => ({
      ...current,
      exercises: current.exercises.map((item) =>
        item.id === exerciseId ? { ...item, sets } : item,
      ),
    }));
    setDraftNotice(
      `Applied last session to ${applied} empty set${applied === 1 ? "" : "s"}. Review the values before completing each set.`,
    );
  }

  /* ------------------------------- actions ------------------------------- */

  async function handleRetry() {
    if (savingRef.current || conflictRef.current) return;
    await runAutoSave();
  }

  async function handleResolveConflict() {
    if (resolvingConflict) return;
    setResolvingConflict(true);
    setConflictError(null);
    try {
      const response = await fetch(`/api/workouts/${workoutId}`, { cache: "no-store" });
      const data = (await response.json().catch(() => null)) as {
        ok?: boolean;
        workout?: WorkoutDetail;
      } | null;
      if (!response.ok || !data?.workout) {
        setConflictError("Couldn't load the latest version. Check your connection and try again.");
        return;
      }
      const latest = data.workout;
      const expectedStatus = isEditMode ? "completed" : "active";
      if (latest.status !== expectedStatus) {
        markConflict(null);
        if (isEditMode) router.push(`/workouts/${workoutId}`);
        else router.refresh();
        return;
      }
      const nextDraft = draftFromWorkout(latest, units);
      const nextSerialized = serializeDraft(nextDraft, units);
      serverVersionRef.current = latest.version;
      savedFingerprintRef.current = nextSerialized.fingerprint ?? "";
      setSavedFingerprint(nextSerialized.fingerprint ?? "");
      pendingRef.current = null;
      clearTimer();
      setDraft(nextDraft);
      markConflict(null);
      markFailure(null);
      setConflictError(null);
      setRemoveConfirmId(null);
      setDraftNotice("Latest saved version loaded. Local unsaved changes were discarded.");
    } catch {
      setConflictError("Couldn't load the latest version. Check your connection and try again.");
    } finally {
      setResolvingConflict(false);
    }
  }

  async function handleDoneEditing() {
    if (leavingEdit) return;
    setLeavingEdit(true);
    const outcome = await flushSave();
    if (!outcome.ok) {
      setLeavingEdit(false);
      return;
    }
    clearStoredDraft();
    router.push(`/workouts/${workoutId}?edited=1`);
  }

  async function handleFinish() {
    if (finishBusy) return;
    setFinishBusy(true);
    setFinishError(null);
    const flushed = await flushSave();
    if (!flushed.ok) {
      setFinishError(
        flushed.error ??
          "Your latest changes could not be saved. Resolve the issue above, then try finishing again.",
      );
      setFinishBusy(false);
      return;
    }
    try {
      const response = await fetch(`/api/workouts/${workoutId}/finish`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ version: serverVersionRef.current }),
      });
      const data = (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        code?: string;
        workout?: WorkoutDetail;
      } | null;
      if (response.ok && data?.ok) {
        clearStoredDraft();
        router.push(`/workouts/${workoutId}?finished=1`);
        return;
      }
      if (response.status === 409) {
        setFinishOpen(false);
        markConflict({
          kind: data?.code === "not_active" ? "ended" : "conflict",
          message: data?.error ?? "This workout changed in another session.",
        });
        return;
      }
      if (response.status === 404) {
        setFinishError("This workout no longer exists.");
      } else if (response.status === 401) {
        setFinishError("Your session has expired. Sign in again in a new tab, then retry.");
      } else {
        setFinishError(data?.error ?? "Unable to finish the workout. Please try again.");
      }
    } catch {
      setFinishError("Couldn't reach the server. Check your connection and try again.");
    }
    setFinishBusy(false);
  }

  async function handleAbandon() {
    if (abandonBusy || !abandonAck) return;
    setAbandonBusy(true);
    setAbandonError(null);
    clearTimer();
    try {
      if (inflightPromiseRef.current) {
        await inflightPromiseRef.current.catch(() => null);
      }
      const response = await fetch(`/api/workouts/${workoutId}/abandon`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ version: serverVersionRef.current }),
      });
      const data = (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        code?: string;
        workout?: WorkoutDetail;
      } | null;
      if (response.ok && data?.ok) {
        clearStoredDraft();
        router.push(`/workouts/${workoutId}?abandoned=1`);
        return;
      }
      if (response.status === 409) {
        setAbandonOpen(false);
        markConflict({
          kind: data?.code === "not_active" ? "ended" : "conflict",
          message: data?.error ?? "This workout changed in another session.",
        });
        return;
      }
      setAbandonError(data?.error ?? "Unable to abandon the workout. Please try again.");
    } catch {
      setAbandonError("Couldn't reach the server. Check your connection and try again.");
    }
    setAbandonBusy(false);
  }

  /* ------------------------------- derived ------------------------------- */

  const filteredOptions = exerciseOptions.filter((option) => {
    const query = pickerSearch.trim().toLowerCase();
    if (!query) return true;
    return (
      option.name.toLowerCase().includes(query) ||
      option.equipment.toLowerCase().includes(query)
    );
  });

  const totalSets = draft.exercises.reduce((sum, exercise) => sum + exercise.sets.length, 0);
  const completedSets = draft.exercises.reduce(
    (sum, exercise) => sum + exercise.sets.filter((set) => set.completedAt !== null).length,
    0,
  );
  const unfinishedSets = totalSets - completedSets;

  const statusText: Record<SaveStatus, string> = {
    saved: "All changes saved",
    dirty: "Unsaved changes",
    saving: "Saving…",
    error: "Save failed",
    invalid: "Not saved — fix highlighted fields",
    conflict: "Sync conflict",
  };

  const replacingExercise =
    pickerMode && pickerMode !== "add"
      ? draft.exercises.find((exercise) => exercise.id === pickerMode.replaceId) ?? null
      : null;

  function handlePickerSelect(option: ExercisePickerOption) {
    if (pickerMode === "add") {
      addExercise(option);
    } else if (pickerMode && replacingExercise) {
      replaceExercise(replacingExercise.id, option);
    }
    setPickerMode(null);
    setPickerSearch("");
  }

  return (
    <div className="animate-fade-rise">
      {/* Title + actions */}
      <div className="flex flex-col gap-4 border-b border-line pb-5 xl:flex-row xl:items-start xl:justify-between">
        <div className="min-w-0 flex-1">
          <p className="eyebrow flex items-center gap-2">
            <Timer aria-hidden="true" className="size-3.5" />
            {isEditMode ? "Edit completed workout" : "Active workout"}
          </p>
          <label className="mt-1.5 block">
            <span className="sr-only">Workout title</span>
            <input
              className="w-full rounded-lg border border-transparent bg-transparent px-0 py-0.5 text-2xl font-extrabold tracking-tight outline-none transition-colors hover:border-line focus:border-accent focus:px-2 md:text-3xl"
              value={draft.title}
              maxLength={80}
              onChange={(event) =>
                setDraft((current) => ({ ...current, title: event.target.value }))
              }
              aria-invalid={draft.title.trim() === ""}
              placeholder="Workout title"
            />
          </label>
          <p className="mt-1.5 text-sm text-muted">
            Started {formatDateTime(workout.startAt, workout.timezone)}
            {isEditMode
              ? workout.endAt
                ? ` · Finished ${formatDateTime(workout.endAt, workout.timezone)}`
                : ""
              : ` · ${formatSeconds(elapsedSeconds)} elapsed`}
            {workout.planSnapshot?.routineTitle
              ? ` · Planned from “${workout.planSnapshot.routineTitle}”`
              : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <CheckInControl
            workoutId={workoutId}
            initialCheckIn={initialCheckIn}
            autoOpen={autoOpenCheckIn}
          />
          {isEditMode ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => void handleDoneEditing()}
              disabled={leavingEdit}
            >
              {leavingEdit ? <Spinner label="Saving changes" className="text-muted" /> : "Back to workout"}
            </Button>
          ) : (
            <Button
              type="button"
              variant="primary"
              onClick={() => {
                setFinishError(null);
                setFinishOpen(true);
              }}
              disabled={conflict !== null}
            >
              <Flag aria-hidden="true" className="size-4" />
              Finish workout
            </Button>
          )}
        </div>
      </div>

      {/* Save status */}
      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line bg-surface px-3.5 py-2.5">
        <span
          role="status"
          aria-live="polite"
          className={
            "flex items-center gap-1.5 text-sm font-semibold " +
            (saveStatus === "saved"
              ? "text-accent"
              : saveStatus === "saving" || saveStatus === "dirty"
                ? "text-muted"
                : "text-danger")
          }
        >
          {saveStatus === "saved" ? (
            <Cloud aria-hidden="true" className="size-4" />
          ) : saveStatus === "saving" || saveStatus === "dirty" ? (
            saveStatus === "saving" ? (
              <Spinner label="Saving" className="text-muted" />
            ) : (
              <CloudOff aria-hidden="true" className="size-4" />
            )
          ) : (
            <TriangleAlert aria-hidden="true" className="size-4" />
          )}
          {statusText[saveStatus]}
        </span>
        {saveStatus === "error" && saveError ? (
          <span className="min-w-0 flex-1 text-xs text-danger">{saveError}</span>
        ) : saveStatus === "invalid" && saveError ? (
          <span className="min-w-0 flex-1 text-xs text-danger">{saveError}</span>
        ) : null}
        {saveStatus === "error" ? (
          <Button type="button" variant="secondary" size="sm" onClick={() => void handleRetry()}>
            <RefreshCw aria-hidden="true" className="size-3.5" />
            Retry save
          </Button>
        ) : null}
        <span className="ml-auto font-mono text-[0.68rem] text-muted">
          {completedSets}/{totalSets} sets complete
        </span>
      </div>

      {offline ? (
        <p
          role="status"
          className="mt-3 flex items-start gap-2 rounded-lg border border-warn/40 bg-warn/10 px-3.5 py-2.5 text-xs leading-relaxed text-warn"
        >
          <CloudOff aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            You are offline. Edits stay in a draft on this device and save automatically when the
            connection returns.
          </span>
        </p>
      ) : null}

      {draftNotice ? (
        <div
          role="status"
          className="mt-3 rounded-lg border border-accent/35 bg-accent-soft px-3.5 py-2.5 text-sm text-accent"
        >
          <div className="flex items-start justify-between gap-3">
            <p className="leading-relaxed">{draftNotice}</p>
            <button
              type="button"
              onClick={() => setDraftNotice(null)}
              aria-label="Dismiss draft notice"
              className="-mr-1 -mt-1 grid size-8 shrink-0 place-items-center rounded-md transition-colors hover:bg-accent/10"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
        </div>
      ) : null}

      {isEditMode ? (
        <p className="mt-3 text-xs leading-relaxed text-muted">
          Changes save automatically to this finished session. Personal records, trends and context
          comparisons recompute from the saved values; warm-up, drop and failure sets remain classified
          separately. Use “Done editing” to save any pending change and review the session.
        </p>
      ) : null}

      {/* Rest timer */}
      {!isEditMode && restTimer.active && !restTimer.isComplete && restTimer.remaining !== null ? (
        <div className="sticky top-14 z-10 mt-3 md:top-16">
          <RestTimerBar
            remaining={restTimer.remaining}
            total={restTimer.total}
            isComplete={false}
            onAdd={restTimer.addTime}
            onClear={restTimer.clear}
          />
        </div>
      ) : !isEditMode && restTimer.active && restTimer.isComplete ? (
        <div className="sticky top-14 z-10 mt-3 md:top-16">
          <RestTimerBar
            remaining={0}
            total={restTimer.total}
            isComplete
            onAdd={restTimer.addTime}
            onClear={restTimer.clear}
          />
        </div>
      ) : null}

      {/* Exercise list */}
      <div className="mt-5 grid gap-4">
        {draft.exercises.length === 0 ? (
          <div className="surface-card flex flex-col items-center gap-3 px-5 py-10 text-center">
            <span className="grid size-11 place-items-center rounded-xl border border-line bg-surface-2 text-accent">
              <Plus aria-hidden="true" className="size-5" />
            </span>
            <div>
              <h2 className="text-lg font-bold tracking-tight">Add your first exercise</h2>
              <p className="mx-auto mt-1 max-w-md text-sm text-muted">
                Pick from the exercise library or your own custom exercises. You can add or swap
                anything as the session goes on.
              </p>
            </div>
            <Button
              type="button"
              variant="primary"
              onClick={() => {
                setPickerSearch("");
                setPickerMode("add");
              }}
            >
              <Plus aria-hidden="true" className="size-4" />
              Add exercise
            </Button>
          </div>
        ) : (
          draft.exercises.map((exercise, index) => (
            <ExerciseCard
              key={exercise.id}
              exercise={exercise}
              index={index}
              count={draft.exercises.length}
              units={units}
              noteOpen={noteOpen}
              removeConfirm={removeConfirmId === exercise.id}
              previous={previousReferences[exerciseComparableKey(exercise)] ?? null}
              onApplyPrevious={() => applyPreviousForExercise(exercise.id)}
              onStartRest={
                !isEditMode &&
                Number(exercise.restSeconds) > 0 &&
                Number.isFinite(Number(exercise.restSeconds))
                  ? () => restTimer.start(Number(exercise.restSeconds))
                  : undefined
              }
              onUpdate={(patch) => updateExercise(exercise.id, patch)}
              onMove={(direction) => moveExercise(exercise.id, direction)}
              onReplace={() => {
                setPickerSearch("");
                setPickerMode({ replaceId: exercise.id });
              }}
              onRequestRemove={() => setRemoveConfirmId(exercise.id)}
              onCancelRemove={() => setRemoveConfirmId(null)}
              onRemove={() => removeExercise(exercise.id)}
              onAddSet={() => addSet(exercise.id)}
              onSetField={(setId, field, value) => updateSetField(exercise.id, setId, field, value)}
              onToggleComplete={(setId) => toggleSetComplete(exercise.id, setId)}
              onRemoveSet={(setId) => removeSet(exercise.id, setId)}
              onToggleNote={toggleNote}
            />
          ))
        )}

        {draft.exercises.length > 0 ? (
          <button
            type="button"
            onClick={() => {
              setPickerSearch("");
              setPickerMode("add");
            }}
            className="flex min-h-14 items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong bg-surface/50 text-sm font-semibold text-muted transition-colors hover:border-accent hover:text-accent"
          >
            <Plus aria-hidden="true" className="size-4" />
            Add exercise
          </button>
        ) : null}
      </div>

      {/* Footer actions */}
      <div className="mt-8 flex flex-wrap items-center gap-2 border-t border-line pt-5">
        {isEditMode ? (
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => void handleDoneEditing()}
            disabled={leavingEdit}
          >
            {leavingEdit ? <Spinner label="Saving changes" className="text-accent-ink" /> : "Done editing"}
          </Button>
        ) : (
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-danger hover:bg-danger/10"
              onClick={() => {
                setAbandonAck(false);
                setAbandonError(null);
                setAbandonOpen(true);
              }}
            >
              Abandon workout
            </Button>
            <Button
              type="button"
              variant="primary"
              className="ml-auto"
              onClick={() => {
                setFinishError(null);
                setFinishOpen(true);
              }}
              disabled={conflict !== null}
            >
              <Flag aria-hidden="true" className="size-4" />
              Finish workout
            </Button>
          </>
        )}
      </div>

      {/* Exercise picker */}
      <Sheet
        open={pickerMode !== null}
        onClose={() => {
          setPickerMode(null);
          setPickerSearch("");
        }}
        eyebrow={pickerMode === "add" ? "Add exercise" : "Replace exercise"}
        title={
          pickerMode === "add"
            ? "Choose an exercise"
            : replacingExercise
              ? `Replace ${replacingExercise.snapshot.name}`
              : "Replace exercise"
        }
        description={
          pickerMode === "add"
            ? "Built-in and custom exercises available for your account."
            : "Replacing an exercise keeps its set rows but clears logged results because the metric may change."
        }
      >
        <div className="grid gap-3">
          <label className="relative block">
            <span className="sr-only">Search exercises</span>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
            />
            <input
              className="field-input pl-9"
              placeholder="Search by name or equipment"
              value={pickerSearch}
              onChange={(event) => setPickerSearch(event.target.value)}
              autoFocus
            />
          </label>

          {exerciseOptions.length === 0 ? (
            <p className="rounded-lg border border-line bg-bg px-3.5 py-3 text-sm text-muted">
              No exercises are available yet. Add one in the Exercise library first.
            </p>
          ) : filteredOptions.length === 0 ? (
            <p className="rounded-lg border border-line bg-bg px-3.5 py-3 text-sm text-muted">
              No exercises match “{pickerSearch.trim()}”.
            </p>
          ) : (
            <ul className="grid gap-1.5">
              {filteredOptions.map((option) => {
                const currentId =
                  pickerMode && pickerMode !== "add" ? replacingExercise?.exerciseId : null;
                const isCurrent = currentId === option.id;
                return (
                  <li key={option.id}>
                    <button
                      type="button"
                      onClick={() => handlePickerSelect(option)}
                      className="flex min-h-13 w-full items-center justify-between gap-3 rounded-lg border border-line bg-bg px-3.5 py-2.5 text-left transition-colors hover:border-accent hover:bg-accent-soft/40"
                    >
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold">{option.name}</span>
                          {option.builtIn ? null : (
                            <span className="rounded-full border border-line px-1.5 py-0.5 text-[0.62rem] font-semibold text-muted">
                              Custom
                            </span>
                          )}
                          {isCurrent ? (
                            <span className="rounded-full border border-accent/40 bg-accent-soft px-1.5 py-0.5 text-[0.62rem] font-semibold text-accent">
                              Current
                            </span>
                          ) : null}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted">
                          {option.equipment} · {metricLabels[option.metric] ?? option.metric}
                          {option.convention ? ` · ${conventionLabels[option.convention]}` : ""}
                        </span>
                      </span>
                      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Sheet>

      {/* Finish sheet */}
      <Sheet
        open={finishOpen}
        onClose={() => {
          if (!finishBusy) setFinishOpen(false);
        }}
        dismissible={!finishBusy}
        eyebrow="Complete session"
        title="Finish this workout?"
        description="Finishing saves the session to your history. You can add or edit a pre-workout check-in afterwards."
      >
        <div className="grid gap-4">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-line bg-bg p-3">
              <dt className="text-[0.66rem] font-semibold uppercase tracking-wide text-muted">Exercises</dt>
              <dd className="mt-1 font-mono text-2xl font-bold">{draft.exercises.length}</dd>
            </div>
            <div className="rounded-lg border border-line bg-bg p-3">
              <dt className="text-[0.66rem] font-semibold uppercase tracking-wide text-muted">Sets done</dt>
              <dd className="mt-1 font-mono text-2xl font-bold">
                {completedSets}
                <span className="text-sm font-normal text-muted">/{totalSets}</span>
              </dd>
            </div>
            <div className="rounded-lg border border-line bg-bg p-3">
              <dt className="text-[0.66rem] font-semibold uppercase tracking-wide text-muted">Elapsed</dt>
              <dd className="mt-1 font-mono text-lg font-bold leading-8">{formatSeconds(elapsedSeconds)}</dd>
            </div>
            <div className="rounded-lg border border-line bg-bg p-3">
              <dt className="text-[0.66rem] font-semibold uppercase tracking-wide text-muted">Title</dt>
              <dd className="mt-1 truncate text-sm font-semibold">{draft.title.trim() || "Untitled"}</dd>
            </div>
          </dl>

          {unfinishedSets > 0 ? (
            <div className="flex items-start gap-2.5 rounded-lg border border-warn/40 bg-warn/10 px-3.5 py-3 text-sm text-warn">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <p>
                <span className="font-semibold">
                  {unfinishedSets} {unfinishedSets === 1 ? "set is" : "sets are"} not marked complete.
                </span>{" "}
                They will be kept with their current values as incomplete sets and will not count as
                completed work.
              </p>
            </div>
          ) : totalSets === 0 ? (
            <div className="flex items-start gap-2.5 rounded-lg border border-warn/40 bg-warn/10 px-3.5 py-3 text-sm text-warn">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <p>This workout has no exercises recorded. It will be saved as an empty completed session.</p>
            </div>
          ) : null}

          {saveStatus === "error" || saveStatus === "invalid" ? (
            <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-3 text-sm text-danger">
              {saveError ?? "Your latest changes are not saved yet."}
            </p>
          ) : null}

          {finishError ? (
            <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-3 text-sm text-danger">
              {finishError}
            </p>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setFinishOpen(false)}
              disabled={finishBusy}
            >
              Keep logging
            </Button>
            <Button type="button" variant="primary" onClick={() => void handleFinish()} disabled={finishBusy}>
              {finishBusy ? <Spinner label="Finishing workout" className="text-accent-ink" /> : "Finish workout"}
            </Button>
          </div>
        </div>
      </Sheet>

      {/* Abandon sheet */}
      <Sheet
        open={abandonOpen}
        onClose={() => {
          if (!abandonBusy) setAbandonOpen(false);
        }}
        dismissible={!abandonBusy}
        eyebrow="Discard session"
        title="Abandon this workout?"
        description="Abandoning marks the session as abandoned. It stays visible in your account but is excluded from performance analytics."
      >
        <div className="grid gap-4">
          <div className="flex items-start gap-2.5 rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-3 text-sm text-danger">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <p>
              Any unsaved changes on this page will be discarded, and abandoned workouts cannot be
              reopened or finished later.
            </p>
          </div>

          <label className="flex min-h-11 cursor-pointer items-start gap-2.5 rounded-lg border border-line bg-bg px-3.5 py-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-[var(--accent)]"
              checked={abandonAck}
              onChange={(event) => setAbandonAck(event.target.checked)}
              disabled={abandonBusy}
            />
            <span>I understand this session will be marked abandoned and excluded from analytics.</span>
          </label>

          {abandonError ? (
            <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-3 text-sm text-danger">
              {abandonError}
            </p>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setAbandonOpen(false)}
              disabled={abandonBusy}
            >
              Keep workout
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => void handleAbandon()}
              disabled={abandonBusy || !abandonAck}
            >
              {abandonBusy ? <Spinner label="Abandoning workout" /> : "Abandon workout"}
            </Button>
          </div>
        </div>
      </Sheet>

      {/* Conflict sheet */}
      <Sheet
        open={conflict !== null}
        onClose={() => {}}
        dismissible={false}
        eyebrow="Sync conflict"
        title={conflict?.kind === "ended" ? "This workout already ended" : "This workout changed elsewhere"}
        description={
          conflict?.message ??
          "Another tab or device saved a newer version of this workout. Your local changes were not saved over it."
        }
      >
        <div className="grid gap-4">
          <p className="text-sm leading-relaxed text-muted">
            {conflict?.kind === "ended"
              ? "Load the current version to see its summary. Local unsaved edits on this page will be discarded."
              : "Load the latest saved version to continue from the most recent state. Your local unsaved edits on this page will be discarded."}
          </p>
          {conflictError ? (
            <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-3 text-sm text-danger">
              {conflictError}
            </p>
          ) : null}
          <div className="flex justify-end">
            <Button
              type="button"
              variant="primary"
              onClick={() => void handleResolveConflict()}
              disabled={resolvingConflict}
            >
              {resolvingConflict ? (
                <Spinner label="Loading latest version" className="text-accent-ink" />
              ) : (
                "Load latest version"
              )}
            </Button>
          </div>
        </div>
      </Sheet>
    </div>
  );
}
