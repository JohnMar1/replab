import { genericCsvAdapter } from "./adapters/generic-csv";
import { replabJsonAdapter } from "./adapters/replab-json";
import type { ImportAdapter } from "./types";

/** Registered import adapters. External trackers can be added here by format. */
export const importAdapters: ImportAdapter[] = [replabJsonAdapter, genericCsvAdapter];

export interface SelectAdapterInput {
  filename: string;
  content: string;
  /** Adapter id, format ("json"/"csv") or "auto". */
  requested?: string | null;
}

/**
 * Chooses an adapter explicitly or by sniffing the filename/content. Returns
 * null when nothing supports the file so callers can report a clear error.
 */
export function selectImportAdapter(input: SelectAdapterInput): ImportAdapter | null {
  const requested = input.requested?.trim().toLowerCase();
  if (requested && requested !== "auto") {
    const byId = importAdapters.find((adapter) => adapter.id === requested);
    if (byId) return byId;
    const byFormat = importAdapters.find((adapter) => adapter.format === requested);
    return byFormat ?? null;
  }

  const explicitExtension = /\.(json|csv)$/i.exec(input.filename.trim());
  if (explicitExtension) {
    const format = explicitExtension[1].toLowerCase();
    const candidates = importAdapters.filter((adapter) => adapter.format === format);
    for (const adapter of candidates) {
      if (adapter.detect(input)) return adapter;
    }
    return candidates[0] ?? null;
  }

  for (const adapter of importAdapters) {
    if (adapter.detect(input)) return adapter;
  }
  return null;
}
