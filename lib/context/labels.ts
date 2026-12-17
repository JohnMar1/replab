import type { CheckInFields, MealStatus } from "../types";
import { formatNumber } from "../utils";

export const mealStatusLabels: Record<MealStatus, string> = {
  not_eaten: "Not eaten",
  light: "Light meal",
  regular: "Regular meal",
  large: "Large meal",
  prefer_not_to_say: "Prefer not to say",
};

export function countCheckInFields(checkIn: CheckInFields): number {
  const fields: unknown[] = [
    checkIn.sleepHours,
    checkIn.sleepQuality,
    checkIn.energy,
    checkIn.mealTimingMinutes,
    checkIn.mealStatus,
    checkIn.caffeineUsed,
    checkIn.caffeineMg,
    checkIn.stress,
    checkIn.hydrationFeeling,
    checkIn.soreness,
    checkIn.notes,
  ];
  let count = fields.filter((value) => value !== null && value !== "").length;
  if (checkIn.tags.length > 0) count += 1;
  return count;
}

export function hasExpandedCheckInContent(checkIn: CheckInFields | null): boolean {
  if (!checkIn) return false;
  return (
    checkIn.sleepQuality !== null ||
    checkIn.mealStatus !== null ||
    checkIn.caffeineMg !== null ||
    checkIn.stress !== null ||
    checkIn.hydrationFeeling !== null ||
    checkIn.soreness !== null ||
    (checkIn.notes !== null && checkIn.notes !== "") ||
    checkIn.tags.length > 0
  );
}

function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** Human-readable rows for a saved check-in; unknown (null) fields are omitted. */
export function checkInDetailRows(checkIn: CheckInFields): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  if (checkIn.sleepHours !== null) {
    rows.push({ label: "Sleep duration", value: `${formatNumber(checkIn.sleepHours, 2)} h` });
  }
  if (checkIn.sleepQuality !== null) {
    rows.push({ label: "Sleep quality", value: `${checkIn.sleepQuality} / 5` });
  }
  if (checkIn.energy !== null) rows.push({ label: "Energy", value: `${checkIn.energy} / 5` });
  if (checkIn.mealTimingMinutes !== null) {
    rows.push({ label: "Meal timing", value: `${formatMinutes(checkIn.mealTimingMinutes)} since last meal` });
  }
  if (checkIn.mealStatus !== null) {
    rows.push({ label: "Meal status", value: mealStatusLabels[checkIn.mealStatus] });
  }
  if (checkIn.caffeineUsed !== null) {
    rows.push({ label: "Caffeine", value: checkIn.caffeineUsed ? "Yes" : "No" });
  }
  if (checkIn.caffeineMg !== null) {
    rows.push({ label: "Caffeine amount", value: `${formatNumber(checkIn.caffeineMg, 0)} mg` });
  }
  if (checkIn.stress !== null) rows.push({ label: "Stress", value: `${checkIn.stress} / 5` });
  if (checkIn.hydrationFeeling !== null) {
    rows.push({ label: "Hydration feeling", value: `${checkIn.hydrationFeeling} / 5` });
  }
  if (checkIn.soreness !== null) rows.push({ label: "Soreness", value: `${checkIn.soreness} / 5` });
  if (checkIn.tags.length > 0) rows.push({ label: "Tags", value: checkIn.tags.join(", ") });
  if (checkIn.notes) rows.push({ label: "Notes", value: checkIn.notes });
  return rows;
}
