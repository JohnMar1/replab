"use client";

import { useEffect, useState } from "react";
import { Timer } from "lucide-react";
import { Button } from "@/components/ui/button";

const STORAGE_PREFIX = "replab:rest:";

interface StoredTimer {
  endsAt: number;
  total: number;
}

export interface RestTimerController {
  active: boolean;
  remaining: number | null;
  total: number;
  isComplete: boolean;
  start: (seconds: number) => void;
  addTime: (seconds: number) => void;
  clear: () => void;
}

function storeTimer(workoutId: string, timer: StoredTimer | null) {
  try {
    if (timer) {
      window.localStorage.setItem(STORAGE_PREFIX + workoutId, JSON.stringify(timer));
    } else {
      window.localStorage.removeItem(STORAGE_PREFIX + workoutId);
    }
  } catch {
    // Local storage can be unavailable in private modes; the timer still works in memory.
  }
}

/** Optional persistent rest countdown scoped to one active workout. */
export function useRestTimer(workoutId: string): RestTimerController {
  const [timer, setTimer] = useState<StoredTimer | null>(null);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timeout = window.setTimeout(() => {
      if (cancelled) return;
      const current = Date.now();
      setNow(current);
      try {
        const raw = window.localStorage.getItem(STORAGE_PREFIX + workoutId);
        if (!raw) return;
        const parsed = JSON.parse(raw) as Partial<StoredTimer>;
        if (
          typeof parsed.endsAt === "number" &&
          typeof parsed.total === "number" &&
          parsed.total > 0 &&
          parsed.endsAt > current
        ) {
          setTimer({ endsAt: parsed.endsAt, total: parsed.total });
        } else {
          window.localStorage.removeItem(STORAGE_PREFIX + workoutId);
        }
      } catch {
        // Ignore malformed or unavailable storage.
      }
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [workoutId]);

  useEffect(() => {
    if (!timer) return;
    const interval = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= timer.endsAt) {
        window.clearInterval(interval);
      }
    }, 250);
    return () => window.clearInterval(interval);
  }, [timer]);

  function start(seconds: number) {
    const total = Math.max(1, Math.round(seconds));
    const next = { endsAt: Date.now() + total * 1000, total };
    setTimer(next);
    setNow(Date.now());
    storeTimer(workoutId, next);
  }

  function addTime(seconds: number) {
    if (!timer) return;
    const base = Math.max(timer.endsAt, Date.now());
    const next = { endsAt: base + seconds * 1000, total: timer.total + seconds };
    setTimer(next);
    setNow(Date.now());
    storeTimer(workoutId, next);
  }

  function clear() {
    setTimer(null);
    storeTimer(workoutId, null);
  }

  const remaining = timer && now !== null ? Math.max(0, Math.ceil((timer.endsAt - now) / 1000)) : null;
  return {
    active: timer !== null,
    remaining,
    total: timer?.total ?? 0,
    isComplete: timer !== null && remaining === 0,
    start,
    addTime,
    clear,
  };
}

export function formatTimerClock(seconds: number): string {
  const total = Math.max(0, Math.ceil(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function RestTimerBar({
  remaining,
  total,
  isComplete,
  onAdd,
  onClear,
}: {
  remaining: number;
  total: number;
  isComplete: boolean;
  onAdd: (seconds: number) => void;
  onClear: () => void;
}) {
  const progress = total > 0 ? Math.min(100, Math.max(0, (1 - remaining / total) * 100)) : 100;
  return (
    <div
      className="mb-3 rounded-lg border border-line bg-bg px-3 py-2.5 shadow-sm"
      role="timer"
      aria-label={isComplete ? "Rest complete" : `Rest timer ${formatTimerClock(remaining)} remaining`}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <span
          className={
            "flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide " +
            (isComplete ? "text-accent" : "text-ink")
          }
        >
          <Timer aria-hidden="true" className="size-4" />
          {isComplete ? "Rest complete" : "Resting"}
        </span>
        <span className="font-mono text-xl font-bold tabular-nums">
          {formatTimerClock(remaining)}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          {!isComplete ? (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-9 px-2.5 font-mono text-xs"
                aria-label="Add 30 seconds to rest timer"
                onClick={() => onAdd(30)}
              >
                +30s
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-9 px-2.5 font-mono text-xs"
                aria-label="Add 1 minute to rest timer"
                onClick={() => onAdd(60)}
              >
                +1m
              </Button>
            </>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-9"
            onClick={onClear}
          >
            {isComplete ? "Dismiss" : "Skip rest"}
          </Button>
        </div>
      </div>
      <p className="mt-1 text-[0.68rem] text-muted">
        {isComplete
          ? "Rest finished — start your next set when ready."
          : "Timer keeps running while you scroll; add time or skip in one tap."}
      </p>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-300"
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  );
}
