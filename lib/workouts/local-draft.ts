export const LOCAL_DRAFT_PREFIX = "replab:workout-draft:";
export const LOCAL_DRAFT_SCHEMA_VERSION = 1;
export const LOCAL_DRAFT_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

/** Minimal subset of Web Storage used by the draft helpers. */
export interface DraftStorage {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface LocalDraftRecord<T> {
  schemaVersion: typeof LOCAL_DRAFT_SCHEMA_VERSION;
  savedAt: string;
  baseVersion: number;
  fingerprint: string;
  draft: T;
}

export function localDraftKey(workoutId: string): string {
  return `${LOCAL_DRAFT_PREFIX}${workoutId}`;
}

function removeQuietly(storage: DraftStorage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    // Storage can be unavailable in private modes; recovery is best-effort.
  }
}

/**
 * Reads an unsaved workout draft saved on this device. Malformed, expired or
 * schema-mismatched records are removed and ignored rather than trusted.
 */
export function readLocalDraft<T>(
  storage: DraftStorage,
  workoutId: string,
  options: {
    validate: (value: unknown) => value is T;
    now?: number;
    maxAgeMs?: number;
  },
): LocalDraftRecord<T> | null {
  const key = localDraftKey(workoutId);
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return null;
  }
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    removeQuietly(storage, key);
    return null;
  }

  if (!parsed || typeof parsed !== "object") {
    removeQuietly(storage, key);
    return null;
  }
  const record = parsed as Partial<LocalDraftRecord<unknown>>;
  const savedAtMs = typeof record.savedAt === "string" ? Date.parse(record.savedAt) : Number.NaN;
  const now = options.now ?? Date.now();
  const maxAgeMs = options.maxAgeMs ?? LOCAL_DRAFT_MAX_AGE_MS;
  const validMetadata =
    record.schemaVersion === LOCAL_DRAFT_SCHEMA_VERSION &&
    Number.isFinite(savedAtMs) &&
    savedAtMs <= now + 5 * 60 * 1000 &&
    now - savedAtMs <= maxAgeMs &&
    typeof record.baseVersion === "number" &&
    Number.isInteger(record.baseVersion) &&
    record.baseVersion >= 1 &&
    typeof record.fingerprint === "string" &&
    record.fingerprint.length > 0 &&
    options.validate(record.draft);

  if (!validMetadata) {
    removeQuietly(storage, key);
    return null;
  }

  return {
    schemaVersion: LOCAL_DRAFT_SCHEMA_VERSION,
    savedAt: record.savedAt as string,
    baseVersion: record.baseVersion as number,
    fingerprint: record.fingerprint as string,
    draft: record.draft as T,
  };
}

/** Writes the latest local draft. Returns false when storage is unavailable/full. */
export function writeLocalDraft<T>(
  storage: DraftStorage,
  workoutId: string,
  input: { baseVersion: number; fingerprint: string; draft: T },
  savedAt = new Date(),
): boolean {
  const record: LocalDraftRecord<T> = {
    schemaVersion: LOCAL_DRAFT_SCHEMA_VERSION,
    savedAt: savedAt.toISOString(),
    baseVersion: input.baseVersion,
    fingerprint: input.fingerprint,
    draft: input.draft,
  };
  try {
    storage.setItem(localDraftKey(workoutId), JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}

export function clearLocalDraft(storage: DraftStorage, workoutId: string): void {
  removeQuietly(storage, localDraftKey(workoutId));
}

/** Removes every RepLab workout draft from this device (sign-out/account deletion). */
export function clearAllLocalDrafts(storage: DraftStorage): number {
  const matches: string[] = [];
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith(LOCAL_DRAFT_PREFIX)) matches.push(key);
    }
  } catch {
    return 0;
  }
  for (const key of matches) removeQuietly(storage, key);
  return matches.length;
}
