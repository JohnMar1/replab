import { isValidDateKey, localDateTimeParts } from "../analytics/dates";

/** True when the runtime accepts this IANA timezone identifier. */
export function isValidTimeZone(value: string): boolean {
  if (!value || typeof value !== "string") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

/**
 * Converts a wall-clock date/time in an IANA timezone into the corresponding
 * UTC instant. Used by CSV imports where dates are written as local wall time.
 */
export function zonedWallTimeToUtc(
  dateKey: string,
  hours: number,
  minutes: number,
  timezone: string,
): Date | null {
  if (!isValidDateKey(dateKey) || !isValidTimeZone(timezone)) return null;
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return null;
  }
  const [year, month, day] = dateKey.split("-").map(Number);
  const target = Date.UTC(year, month - 1, day, hours, minutes, 0, 0);

  const asUtc = (timestamp: number): number => {
    const parts = localDateTimeParts(new Date(timestamp), timezone);
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, 0, 0);
  };

  let timestamp = target;
  // Two passes settle DST offset differences; invalid local times land on the
  // nearest valid instant rather than silently shifting to another day.
  for (let pass = 0; pass < 2; pass += 1) {
    const actual = asUtc(timestamp);
    const delta = target - actual;
    if (delta === 0) break;
    timestamp += delta;
  }
  return Number.isFinite(timestamp) ? new Date(timestamp) : null;
}

/** Parses HH:MM (24-hour) into hours/minutes, or null when malformed. */
export function parseTimeOfDay(raw: string): { hours: number; minutes: number } | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(raw.trim());
  if (!match) return null;
  return { hours: Number(match[1]), minutes: Number(match[2]) };
}

const ISO_WITH_ZONE_PATTERN = /(Z|[+-]\d{2}:?\d{2})$/i;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const ISO_LOCAL_DATETIME_PATTERN = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/;

/**
 * Parses a date cell or timestamp from a generic CSV. Accepts:
 * - YYYY-MM-DD (combined with the optional time cell, default 12:00 local time)
 * - ISO datetime with a Z or numeric offset (kept as the exact instant)
 * - ISO local datetime without an offset (interpreted in the row's timezone)
 */
export function parseImportTimestamp(
  dateRaw: string,
  timeRaw: string,
  timezone: string,
): { iso: string; error: null } | { iso: null; error: string } {
  const date = dateRaw.trim();
  const time = timeRaw.trim();
  if (!date) return { iso: null, error: "A date is required." };
  if (!isValidTimeZone(timezone)) return { iso: null, error: `Unknown timezone "${timezone}".` };

  if (ISO_DATE_PATTERN.test(date)) {
    let hours = 12;
    let minutes = 0;
    if (time) {
      const parsed = parseTimeOfDay(time);
      if (!parsed) return { iso: null, error: "Time must use 24-hour HH:MM format." };
      hours = parsed.hours;
      minutes = parsed.minutes;
    }
    const instant = zonedWallTimeToUtc(date, hours, minutes, timezone);
    if (!instant) return { iso: null, error: `Invalid calendar date "${date}".` };
    return { iso: instant.toISOString(), error: null };
  }

  const localMatch = ISO_LOCAL_DATETIME_PATTERN.exec(date);
  if (localMatch) {
    if (time) return { iso: null, error: "Provide either a timestamp in date or a separate time, not both." };
    const dateKey = localMatch[1];
    const hours = Number(localMatch[2]);
    const minutes = Number(localMatch[3]);
    const seconds = localMatch[4] ? Number(localMatch[4]) : 0;
    if (hours > 23 || minutes > 59 || seconds > 59) {
      return { iso: null, error: "Time must be a valid 24-hour clock time." };
    }
    const instant = zonedWallTimeToUtc(dateKey, hours, minutes, timezone);
    if (!instant) return { iso: null, error: `Invalid timestamp "${date}".` };
    return { iso: new Date(instant.getTime() + seconds * 1000).toISOString(), error: null };
  }

  if (ISO_WITH_ZONE_PATTERN.test(date) && /T|\s/.test(date)) {
    if (time) return { iso: null, error: "Provide either a timestamp in date or a separate time, not both." };
    const parsed = Date.parse(date);
    if (!Number.isFinite(parsed)) return { iso: null, error: `Invalid timestamp "${date}".` };
    return { iso: new Date(parsed).toISOString(), error: null };
  }

  return {
    iso: null,
    error: "Date must be YYYY-MM-DD or an ISO 8601 timestamp.",
  };
}
