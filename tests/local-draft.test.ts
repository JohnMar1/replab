import { describe, expect, it } from "vitest";
import {
  clearAllLocalDrafts,
  clearLocalDraft,
  LOCAL_DRAFT_PREFIX,
  localDraftKey,
  readLocalDraft,
  writeLocalDraft,
  type DraftStorage,
} from "@/lib/workouts/local-draft";

class MemoryStorage implements DraftStorage {
  private readonly values = new Map<string, string>();
  failWrites = false;

  get length() {
    return this.values.size;
  }

  key(index: number) {
    return Array.from(this.values.keys())[index] ?? null;
  }

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string) {
    if (this.failWrites) throw new Error("Quota exceeded");
    this.values.set(key, value);
  }

  removeItem(key: string) {
    this.values.delete(key);
  }

  setRaw(key: string, value: string) {
    this.values.set(key, value);
  }
}

interface SampleDraft {
  title: string;
  exercises: { id: string; reps: string[] }[];
}

function isSampleDraft(value: unknown): value is SampleDraft {
  if (!value || typeof value !== "object") return false;
  const record = value as { title?: unknown; exercises?: unknown };
  return (
    typeof record.title === "string" &&
    Array.isArray(record.exercises) &&
    record.exercises.every((exercise) => {
      if (!exercise || typeof exercise !== "object") return false;
      const item = exercise as { id?: unknown; reps?: unknown };
      return (
        typeof item.id === "string" &&
        Array.isArray(item.reps) &&
        item.reps.every((rep) => typeof rep === "string")
      );
    })
  );
}

describe("local workout draft storage", () => {
  it("round-trips a valid draft and keeps workout ids isolated", () => {
    const storage = new MemoryStorage();
    const draft: SampleDraft = { title: "Push day", exercises: [{ id: "e1", reps: ["5", "5"] }] };
    const savedAt = new Date("2026-12-18T09:30:00.000Z");

    expect(
      writeLocalDraft(storage, "w1", { baseVersion: 3, fingerprint: "fp-1", draft }, savedAt),
    ).toBe(true);

    const record = readLocalDraft(storage, "w1", {
      validate: isSampleDraft,
      now: savedAt.getTime() + 60_000,
    });
    expect(record).toEqual({
      schemaVersion: 1,
      savedAt: savedAt.toISOString(),
      baseVersion: 3,
      fingerprint: "fp-1",
      draft,
    });
    expect(localDraftKey("w1")).toBe(`${LOCAL_DRAFT_PREFIX}w1`);
    expect(readLocalDraft(storage, "w2", { validate: isSampleDraft })).toBeNull();
  });

  it("clears malformed, expired, future-dated or schema-mismatched records", () => {
    const storage = new MemoryStorage();
    const now = Date.parse("2026-12-18T10:00:00.000Z");
    const validDraft: SampleDraft = { title: "Legs", exercises: [] };

    storage.setRaw(localDraftKey("broken"), "{not json");
    expect(readLocalDraft(storage, "broken", { validate: isSampleDraft })).toBeNull();
    expect(storage.getItem(localDraftKey("broken"))).toBeNull();

    storage.setRaw(
      localDraftKey("bad-shape"),
      JSON.stringify({
        schemaVersion: 1,
        savedAt: new Date(now).toISOString(),
        baseVersion: 1,
        fingerprint: "fp",
        draft: { title: 42 },
      }),
    );
    expect(readLocalDraft(storage, "bad-shape", { validate: isSampleDraft, now })).toBeNull();
    expect(storage.getItem(localDraftKey("bad-shape"))).toBeNull();

    storage.setRaw(
      localDraftKey("old-schema"),
      JSON.stringify({
        schemaVersion: 2,
        savedAt: new Date(now).toISOString(),
        baseVersion: 1,
        fingerprint: "fp",
        draft: validDraft,
      }),
    );
    expect(readLocalDraft(storage, "old-schema", { validate: isSampleDraft, now })).toBeNull();

    storage.setRaw(
      localDraftKey("expired"),
      JSON.stringify({
        schemaVersion: 1,
        savedAt: new Date(now - 15 * 24 * 60 * 60 * 1000).toISOString(),
        baseVersion: 1,
        fingerprint: "fp",
        draft: validDraft,
      }),
    );
    expect(readLocalDraft(storage, "expired", { validate: isSampleDraft, now })).toBeNull();
    expect(storage.getItem(localDraftKey("expired"))).toBeNull();

    storage.setRaw(
      localDraftKey("future"),
      JSON.stringify({
        schemaVersion: 1,
        savedAt: new Date(now + 60 * 60 * 1000).toISOString(),
        baseVersion: 1,
        fingerprint: "fp",
        draft: validDraft,
      }),
    );
    expect(readLocalDraft(storage, "future", { validate: isSampleDraft, now })).toBeNull();
  });

  it("handles unavailable storage and removes only RepLab drafts in bulk", () => {
    const storage = new MemoryStorage();
    writeLocalDraft(
      storage,
      "w1",
      { baseVersion: 1, fingerprint: "a", draft: { title: "A", exercises: [] } },
      new Date("2026-12-18T09:00:00.000Z"),
    );
    writeLocalDraft(
      storage,
      "w2",
      { baseVersion: 2, fingerprint: "b", draft: { title: "B", exercises: [] } },
      new Date("2026-12-18T09:00:00.000Z"),
    );
    storage.setRaw("replab:rest:w1", '{"endsAt":1,"total":60}');
    storage.setRaw("unrelated", "keep");

    clearLocalDraft(storage, "w1");
    expect(storage.getItem(localDraftKey("w1"))).toBeNull();
    expect(storage.getItem(localDraftKey("w2"))).not.toBeNull();

    expect(clearAllLocalDrafts(storage)).toBe(1);
    expect(storage.getItem(localDraftKey("w2"))).toBeNull();
    expect(storage.getItem("replab:rest:w1")).not.toBeNull();
    expect(storage.getItem("unrelated")).toBe("keep");

    storage.failWrites = true;
    expect(
      writeLocalDraft(storage, "w3", {
        baseVersion: 1,
        fingerprint: "c",
        draft: { title: "C", exercises: [] },
      }),
    ).toBe(false);
  });
});
