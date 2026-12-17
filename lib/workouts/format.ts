import type { ExerciseMetric, ExerciseSnapshot, LoadConvention, Units } from "../types";
import { formatNumber, fromKg, toKg } from "../utils";

export function trimEditableNumber(value: number, maximumFractionDigits = 2): string {
  return String(Number(value.toFixed(maximumFractionDigits)));
}

/** Converts a canonical kg value into a clean string for a display-unit input. */
export function displayInputFromKg(kg: number | null, units: Units): string {
  if (kg === null) return "";
  return trimEditableNumber(fromKg(kg, units));
}

/** Parses a display-unit input into canonical kg; blank stays null (unknown). */
export function kgFromDisplayInput(raw: string, units: Units): number | null {
  if (raw.trim() === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value)) return null;
  return Math.round(toKg(value, units) * 1000) / 1000;
}

/** Parses an input string; blank stays null, explicit zero stays zero. */
export function parseInputNumber(raw: string): number | null {
  if (raw.trim() === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export function formatSetResult(
  set: {
    actualLoadKg: number | null;
    actualReps: number | null;
    actualRpe: number | null;
    durationSeconds: number | null;
    distanceM: number | null;
  },
  snapshot: Pick<ExerciseSnapshot, "metric" | "convention">,
  units: Units,
): string {
  const load = set.actualLoadKg === null ? "—" : `${formatNumber(fromKg(set.actualLoadKg, units), 2)} ${units}`;
  const reps = set.actualReps === null ? "—" : `${set.actualReps}`;
  const duration = set.durationSeconds === null ? "—" : formatSeconds(set.durationSeconds);
  const distance = set.distanceM === null ? "—" : `${formatNumber(set.distanceM, 1)} m`;

  let result: string;
  switch (snapshot.metric as ExerciseMetric) {
    case "load":
      result = `${load} × ${reps} reps`;
      break;
    case "reps":
      result = `${reps} reps`;
      break;
    case "weighted_bodyweight":
      result = `+${load} × ${reps} reps`;
      break;
    case "assisted_bodyweight":
      result = `${load} assistance × ${reps} reps`;
      break;
    case "duration":
      result = duration;
      break;
    case "distance_duration":
      result = `${distance} · ${duration}`;
      break;
    case "distance_load":
      result = `${distance} · ${load}`;
      break;
    default:
      result = "Recorded";
  }
  if (set.actualRpe !== null) {
    result += ` · RPE ${formatNumber(set.actualRpe, 1)}`;
  }
  return result;
}

export function formatSeconds(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  if (total >= 3600) {
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    return minutes ? `${hours} h ${minutes} min` : `${hours} h`;
  }
  if (total >= 60) {
    const minutes = Math.floor(total / 60);
    const rest = total % 60;
    return rest ? `${minutes} min ${rest} s` : `${minutes} min`;
  }
  return `${total} s`;
}

export function formatTargetSummary(
  target: {
    targetRepsMin: number | null;
    targetRepsMax: number | null;
    targetLoadKg: number | null;
    targetRpe: number | null;
    targetDurationSeconds: number | null;
    targetDistanceM: number | null;
  },
  units: Units,
): string | null {
  const parts: string[] = [];
  if (target.targetRepsMin !== null || target.targetRepsMax !== null) {
    const min = target.targetRepsMin ?? "?";
    const max = target.targetRepsMax ?? "?";
    parts.push(min === max ? `${min} reps` : `${min}–${max} reps`);
  }
  if (target.targetDurationSeconds !== null) {
    parts.push(formatSeconds(target.targetDurationSeconds));
  }
  if (target.targetDistanceM !== null) {
    parts.push(`${formatNumber(target.targetDistanceM, 1)} m`);
  }
  if (target.targetLoadKg !== null) {
    parts.push(`@ ${formatNumber(fromKg(target.targetLoadKg, units), 2)} ${units}`);
  }
  if (target.targetRpe !== null) {
    parts.push(`RPE ${formatNumber(target.targetRpe, 1)}`);
  }
  return parts.length ? parts.join(" · ") : null;
}

export function conventionLabel(convention: LoadConvention | null): string | null {
  if (convention === "total") return "Total load";
  if (convention === "per_side") return "Per side";
  if (convention === "per_dumbbell") return "Per dumbbell";
  return null;
}
