/**
 * Date-range presets for the progress charts and session table.
 *
 * Ranges are deliberately simple windows relative to "now"; they are display
 * filters only and never change how observations are computed.
 */
export const PROGRESS_RANGE_OPTIONS = [
  { value: "all", label: "All time", days: null },
  { value: "30", label: "Last 30 days", days: 30 },
  { value: "90", label: "Last 90 days", days: 90 },
  { value: "180", label: "Last 6 months", days: 180 },
  { value: "365", label: "Last 12 months", days: 365 },
] as const;

export type ProgressRange = (typeof PROGRESS_RANGE_OPTIONS)[number]["value"];

const DEFAULT_RANGE: ProgressRange = "all";

export function normalizeProgressRange(raw: unknown): ProgressRange {
  if (typeof raw !== "string") return DEFAULT_RANGE;
  return PROGRESS_RANGE_OPTIONS.some((option) => option.value === raw)
    ? (raw as ProgressRange)
    : DEFAULT_RANGE;
}

/** Inclusive lower bound for a range, or null for all time. */
export function progressRangeStart(range: ProgressRange, now = new Date()): Date | null {
  const option = PROGRESS_RANGE_OPTIONS.find((entry) => entry.value === range);
  if (!option || option.days === null) return null;
  return new Date(now.getTime() - option.days * 24 * 60 * 60 * 1000);
}

export function progressRangeLabel(range: ProgressRange): string {
  return PROGRESS_RANGE_OPTIONS.find((entry) => entry.value === range)?.label ?? "All time";
}
