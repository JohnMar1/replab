"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  CircleAlert,
  ClipboardCheck,
  ClipboardList,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import type { CheckInDTO } from "@/lib/context/check-ins";
import {
  countCheckInFields,
  hasExpandedCheckInContent,
  mealStatusLabels,
} from "@/lib/context/labels";
import type { MealStatus } from "@/lib/types";

interface CheckInFormState {
  sleepHours: string;
  sleepQuality: number | null;
  energy: number | null;
  mealTimingMinutes: string;
  mealStatus: MealStatus | "";
  caffeineUsed: boolean | null;
  caffeineMg: string;
  stress: number | null;
  hydrationFeeling: number | null;
  soreness: number | null;
  notes: string;
  tags: string;
}

function checkInToForm(checkIn: CheckInDTO | null): CheckInFormState {
  return {
    sleepHours: checkIn?.sleepHours === null || checkIn?.sleepHours === undefined ? "" : String(checkIn.sleepHours),
    sleepQuality: checkIn?.sleepQuality ?? null,
    energy: checkIn?.energy ?? null,
    mealTimingMinutes:
      checkIn?.mealTimingMinutes === null || checkIn?.mealTimingMinutes === undefined
        ? ""
        : String(checkIn.mealTimingMinutes),
    mealStatus: checkIn?.mealStatus ?? "",
    caffeineUsed: checkIn?.caffeineUsed ?? null,
    caffeineMg: checkIn?.caffeineMg === null || checkIn?.caffeineMg === undefined ? "" : String(checkIn.caffeineMg),
    stress: checkIn?.stress ?? null,
    hydrationFeeling: checkIn?.hydrationFeeling ?? null,
    soreness: checkIn?.soreness ?? null,
    notes: checkIn?.notes ?? "",
    tags: checkIn?.tags.join(", ") ?? "",
  };
}

function nullableNumber(raw: string): number | null {
  if (raw.trim() === "") return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function ordinalButtonClass(active: boolean): string {
  return (
    "grid min-h-11 min-w-11 place-items-center rounded-lg border font-mono text-sm font-bold transition-colors " +
    (active
      ? "border-accent bg-accent text-accent-ink"
      : "border-line bg-bg text-muted hover:border-line-strong hover:text-ink")
  );
}

function OrdinalScale({
  label,
  value,
  onChange,
  lowLabel,
  highLabel,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  lowLabel: string;
  highLabel: string;
}) {
  return (
    <fieldset>
      <legend className="field-label">{label}</legend>
      <div className="mt-1.5 flex items-center gap-1.5" role="group" aria-label={label}>
        {[1, 2, 3, 4, 5].map((step) => (
          <button
            key={step}
            type="button"
            aria-pressed={value === step}
            aria-label={`${label}: ${step} of 5`}
            className={ordinalButtonClass(value === step)}
            onClick={() => onChange(value === step ? null : step)}
          >
            {step}
          </button>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[0.68rem] text-muted">
        <span>{lowLabel}</span>
        <span>{highLabel}</span>
      </div>
    </fieldset>
  );
}

export function CheckInControl({
  workoutId,
  initialCheckIn,
  autoOpen = false,
  disabled = false,
}: {
  workoutId: string;
  initialCheckIn: CheckInDTO | null;
  autoOpen?: boolean;
  disabled?: boolean;
}) {
  const [checkIn, setCheckIn] = useState<CheckInDTO | null>(initialCheckIn);
  const [open, setOpen] = useState(() => autoOpen && !initialCheckIn && !disabled);
  const [form, setForm] = useState<CheckInFormState>(() => checkInToForm(initialCheckIn));
  const [expanded, setExpanded] = useState(() => hasExpandedCheckInContent(initialCheckIn));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const formId = useId().replace(/:/g, "");
  const router = useRouter();

  function openSheet() {
    setForm(checkInToForm(checkIn));
    setExpanded(hasExpandedCheckInContent(checkIn));
    setError(null);
    setConfirmDelete(false);
    setOpen(true);
  }

  function closeSheet() {
    if (pending || deleting) return;
    setOpen(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || deleting) return;
    setPending(true);
    setError(null);
    try {
      const payload = {
        sleepHours: nullableNumber(form.sleepHours),
        sleepQuality: form.sleepQuality,
        energy: form.energy,
        mealTimingMinutes: nullableNumber(form.mealTimingMinutes),
        mealStatus: form.mealStatus === "" ? null : form.mealStatus,
        caffeineUsed: form.caffeineUsed,
        caffeineMg: nullableNumber(form.caffeineMg),
        stress: form.stress,
        hydrationFeeling: form.hydrationFeeling,
        soreness: form.soreness,
        notes: form.notes.trim() === "" ? null : form.notes,
        tags: form.tags
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean),
      };
      const response = await fetch(`/api/workouts/${workoutId}/check-in`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(
          typeof data.error === "string"
            ? data.error
            : "Unable to save the check-in right now. Please try again.",
        );
        return;
      }
      setCheckIn(data.checkIn as CheckInDTO);
      setOpen(false);
      router.refresh();
    } catch {
      setError("Couldn't reach the server. Your check-in was not saved — check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  async function handleDelete() {
    if (deleting || pending) return;
    setDeleting(true);
    setError(null);
    try {
      const response = await fetch(`/api/workouts/${workoutId}/check-in`, { method: "DELETE" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(typeof data.error === "string" ? data.error : "Unable to delete the check-in right now.");
        return;
      }
      setCheckIn(null);
      setConfirmDelete(false);
      setOpen(false);
      router.refresh();
    } catch {
      setError("Couldn't reach the server. The check-in was not deleted — check your connection and try again.");
    } finally {
      setDeleting(false);
    }
  }

  const filled = checkIn ? countCheckInFields(checkIn) : 0;
  const busy = pending || deleting;

  return (
    <>
      <Button type="button" variant="secondary" onClick={openSheet} disabled={disabled}>
        {checkIn ? (
          <ClipboardCheck aria-hidden="true" className="size-4" />
        ) : (
          <ClipboardList aria-hidden="true" className="size-4" />
        )}
        {disabled
          ? "Check-in unavailable"
          : checkIn
            ? `Check-in · ${filled} ${filled === 1 ? "detail" : "details"}`
            : "Add check-in"}
      </Button>

      <Sheet
        open={open}
        onClose={closeSheet}
        dismissible={!busy}
        eyebrow="Before training"
        title={checkIn ? "Edit check-in" : "How are you starting this session?"}
        description="Optional context for this workout. Every field can be skipped, and unknown stays unknown."
        footer={
          <div className="grid gap-3">
            {confirmDelete ? (
              <div className="rounded-lg border border-danger/40 bg-danger/10 p-3">
                <p className="text-sm font-semibold text-danger">Delete this check-in?</p>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  Only the optional context is removed. The workout and its sets are kept.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button type="button" variant="danger" size="sm" onClick={handleDelete} disabled={busy}>
                    {deleting ? <Spinner label="Deleting" /> : "Yes, delete check-in"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setConfirmDelete(false)}
                    disabled={busy}
                  >
                    Keep it
                  </Button>
                </div>
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              {checkIn && !confirmDelete ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-danger hover:bg-danger/10"
                  onClick={() => setConfirmDelete(true)}
                  disabled={busy}
                >
                  Delete check-in
                </Button>
              ) : null}
              <div className="ml-auto flex gap-2">
                <Button type="button" variant="ghost" onClick={closeSheet} disabled={busy}>
                  {checkIn ? "Cancel" : "Skip"}
                </Button>
                <Button type="submit" form={formId} variant="primary" disabled={busy}>
                  {pending ? <Spinner label="Saving check-in" className="text-accent-ink" /> : "Save check-in"}
                </Button>
              </div>
            </div>
          </div>
        }
      >
        <form id={formId} onSubmit={handleSubmit} className="grid gap-5">
          {error ? (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-3 text-sm text-danger"
            >
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </p>
          ) : null}

          <section className="grid gap-4 sm:grid-cols-2" aria-label="Core check-in fields">
            <label className="field-label">
              Sleep duration (hours)
              <input
                className="field-input font-mono"
                type="number"
                inputMode="decimal"
                min={0}
                max={24}
                step="0.5"
                value={form.sleepHours}
                onChange={(event) => setForm((current) => ({ ...current, sleepHours: event.target.value }))}
                placeholder="Unknown"
              />
            </label>

            <label className="field-label">
              Meal timing
              <span className="relative">
                <input
                  className="field-input pr-16 font-mono"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={1440}
                  step={5}
                  value={form.mealTimingMinutes}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, mealTimingMinutes: event.target.value }))
                  }
                  placeholder="Unknown"
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">
                  min ago
                </span>
              </span>
            </label>

            <OrdinalScale
              label="Energy"
              value={form.energy}
              onChange={(value) => setForm((current) => ({ ...current, energy: value }))}
              lowLabel="Drained"
              highLabel="Charged"
            />

            <fieldset>
              <legend className="field-label">Caffeine used</legend>
              <div className="mt-1.5 flex gap-2" role="group" aria-label="Caffeine used">
                {[
                  { label: "Yes", value: true },
                  { label: "No", value: false },
                ].map((option) => {
                  const active = form.caffeineUsed === option.value;
                  return (
                    <button
                      key={option.label}
                      type="button"
                      aria-pressed={active}
                      className={
                        "min-h-11 min-w-20 rounded-lg border px-4 text-sm font-semibold transition-colors " +
                        (active
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-line bg-bg text-muted hover:border-line-strong hover:text-ink")
                      }
                      onClick={() =>
                        setForm((current) => {
                          const nextUsed = current.caffeineUsed === option.value ? null : option.value;
                          return {
                            ...current,
                            caffeineUsed: nextUsed,
                            caffeineMg: nextUsed === true ? current.caffeineMg : "",
                          };
                        })
                      }
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1 text-[0.68rem] text-muted">
                {form.caffeineUsed === null ? "Left unset means unknown." : "Tap again to clear."}
              </p>
            </fieldset>
          </section>

          <button
            type="button"
            className="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-line bg-bg px-3.5 text-left text-sm font-semibold transition-colors hover:border-line-strong"
            aria-expanded={expanded}
            aria-controls={`${formId}-more`}
            onClick={() => setExpanded((value) => !value)}
          >
            <span>
              More details <span className="font-normal text-muted">(all optional)</span>
            </span>
            <ChevronDown
              aria-hidden="true"
              className={"size-4 text-muted transition-transform " + (expanded ? "rotate-180" : "")}
            />
          </button>

          {expanded ? (
            <section id={`${formId}-more`} className="grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
              <OrdinalScale
                label="Sleep quality"
                value={form.sleepQuality}
                onChange={(value) => setForm((current) => ({ ...current, sleepQuality: value }))}
                lowLabel="Poor"
                highLabel="Great"
              />

              <label className="field-label">
                Meal status
                <select
                  className="field-input"
                  value={form.mealStatus}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      mealStatus: event.target.value as MealStatus | "",
                    }))
                  }
                >
                  <option value="">Not recorded</option>
                  {(Object.keys(mealStatusLabels) as MealStatus[]).map((status) => (
                    <option key={status} value={status}>
                      {mealStatusLabels[status]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field-label">
                Caffeine amount (mg)
                <input
                  className="field-input font-mono disabled:opacity-50"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={2000}
                  step={10}
                  value={form.caffeineMg}
                  disabled={form.caffeineUsed !== true}
                  onChange={(event) => setForm((current) => ({ ...current, caffeineMg: event.target.value }))}
                  placeholder={form.caffeineUsed === true ? "Unknown" : "Mark caffeine used first"}
                />
              </label>

              <OrdinalScale
                label="Stress"
                value={form.stress}
                onChange={(value) => setForm((current) => ({ ...current, stress: value }))}
                lowLabel="Calm"
                highLabel="Very stressed"
              />

              <OrdinalScale
                label="Hydration feeling"
                value={form.hydrationFeeling}
                onChange={(value) => setForm((current) => ({ ...current, hydrationFeeling: value }))}
                lowLabel="Low"
                highLabel="Well hydrated"
              />

              <OrdinalScale
                label="Soreness"
                value={form.soreness}
                onChange={(value) => setForm((current) => ({ ...current, soreness: value }))}
                lowLabel="Fresh"
                highLabel="Very sore"
              />

              <label className="field-label sm:col-span-2">
                Notes <span className="font-normal">(private, optional)</span>
                <textarea
                  className="field-input min-h-20 resize-y"
                  maxLength={1000}
                  value={form.notes}
                  onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))}
                  placeholder="Anything else worth remembering about today's conditions?"
                />
              </label>

              <label className="field-label sm:col-span-2">
                Tags <span className="font-normal">(comma separated, optional)</span>
                <input
                  className="field-input"
                  maxLength={200}
                  value={form.tags}
                  onChange={(event) => setForm((current) => ({ ...current, tags: event.target.value }))}
                  placeholder="late meal, busy day"
                />
                <span className="text-[0.68rem] font-normal text-muted">
                  Up to 10 tags, 24 characters each.
                </span>
              </label>
            </section>
          ) : null}

          <p className="rounded-lg border border-line bg-bg px-3.5 py-3 text-xs leading-relaxed text-muted">
            Optional and private. Core workout tracking works fully without it. By saving, you consent to
            RepLab storing these context details for your account only. Unset fields stay unknown, and you
            can edit or delete this check-in at any time.
          </p>
        </form>
      </Sheet>
    </>
  );
}
