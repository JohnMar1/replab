import type { LocalDateTimeParts } from "./types";

const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_KEY_PATTERN = /^(\d{4})-(\d{2})$/;

/** Local date/time parts for an instant in an IANA timezone (UTC fallback). */
export function localDateTimeParts(timestamp: string | Date, timezone: string): LocalDateTimeParts {
  const date = typeof timestamp === "string" ? new Date(timestamp) : timestamp;
  if (Number.isNaN(date.getTime())) {
    return { year: 1970, month: 1, day: 1, hour: 0, minute: 0 };
  }
  const read = (timeZone: string) => {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const parts = formatter.formatToParts(date);
    const value = (type: Intl.DateTimeFormatPartTypes) =>
      Number(parts.find((part) => part.type === type)?.value ?? 0);
    return {
      year: value("year"),
      month: value("month"),
      day: value("day"),
      hour: value("hour") % 24,
      minute: value("minute"),
    };
  };
  try {
    return read(timezone || "UTC");
  } catch {
    return read("UTC");
  }
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** Local YYYY-MM-DD date key for an instant in an IANA timezone. */
export function localDateKey(timestamp: string | Date, timezone: string): string {
  const parts = localDateTimeParts(timestamp, timezone);
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
}

/** Local YYYY-MM month key for an instant in an IANA timezone. */
export function localMonthKey(timestamp: string | Date, timezone: string): string {
  const parts = localDateTimeParts(timestamp, timezone);
  return `${parts.year}-${pad(parts.month)}`;
}

/** Minutes since local midnight (0–1439). */
export function localTimeMinutes(timestamp: string | Date, timezone: string): number {
  const parts = localDateTimeParts(timestamp, timezone);
  return parts.hour * 60 + parts.minute;
}

export function isValidDateKey(value: string): boolean {
  const match = DATE_KEY_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function isValidMonthKey(value: string): boolean {
  const match = MONTH_KEY_PATTERN.exec(value);
  if (!match) return false;
  const month = Number(match[2]);
  return month >= 1 && month <= 12;
}

function parseDateKey(dateKey: string): Date {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function toDateKey(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  const date = parseDateKey(dateKey);
  date.setUTCDate(date.getUTCDate() + days);
  return toDateKey(date);
}

/** Monday-based week start (YYYY-MM-DD) for a local date key. */
export function startOfWeekMonday(dateKey: string): string {
  const date = parseDateKey(dateKey);
  const weekday = date.getUTCDay(); // 0 = Sunday
  const offset = (weekday + 6) % 7;
  date.setUTCDate(date.getUTCDate() - offset);
  return toDateKey(date);
}

export function monthOfDateKey(dateKey: string): string {
  return dateKey.slice(0, 7);
}

export function shiftMonthKey(monthKey: string, delta: number): string {
  const [year, month] = monthKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}`;
}

export function daysInMonthKey(monthKey: string): number {
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export interface CalendarCell {
  dateKey: string;
  day: number;
  inMonth: boolean;
}

/** Six-week Monday-first calendar grid covering the month. */
export function buildMonthGrid(monthKey: string): CalendarCell[] {
  const firstDateKey = `${monthKey}-01`;
  const gridStart = startOfWeekMonday(firstDateKey);
  const cells: CalendarCell[] = [];
  for (let index = 0; index < 42; index += 1) {
    const dateKey = addDaysToDateKey(gridStart, index);
    cells.push({
      dateKey,
      day: Number(dateKey.slice(8, 10)),
      inMonth: dateKey.slice(0, 7) === monthKey,
    });
  }
  return cells;
}

/** Elapsed days between two ISO timestamps (may be fractional). */
export function elapsedDaysBetween(earlierIso: string, laterIso: string): number | null {
  const earlier = new Date(earlierIso).getTime();
  const later = new Date(laterIso).getTime();
  if (!Number.isFinite(earlier) || !Number.isFinite(later)) return null;
  return (later - earlier) / 86_400_000;
}
