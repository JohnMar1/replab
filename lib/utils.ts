import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const formatters = new Map<string, Intl.NumberFormat>();

export function formatNumber(value: number, maximumFractionDigits = 1): string {
  const key = String(maximumFractionDigits);
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat("en", { maximumFractionDigits });
    formatters.set(key, formatter);
  }
  return formatter.format(value);
}

export function formatDate(timestamp: string | Date, timezone = "UTC"): string {
  const date = typeof timestamp === "string" ? new Date(timestamp) : timestamp;
  try {
    return new Intl.DateTimeFormat("en", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: timezone,
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(date);
  }
}

export function formatDateTime(timestamp: string | Date, timezone = "UTC"): string {
  const date = typeof timestamp === "string" ? new Date(timestamp) : timestamp;
  try {
    return new Intl.DateTimeFormat("en", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: timezone,
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }).format(date);
  }
}

/** Converts a display weight in the user's unit to canonical kilograms. */
export function toKg(value: number, units: "kg" | "lb"): number {
  return units === "lb" ? value * 0.45359237 : value;
}

export function fromKg(value: number, units: "kg" | "lb"): number {
  return units === "lb" ? value / 0.45359237 : value;
}
