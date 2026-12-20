import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import {
  checkIns,
  consents,
  exercises,
  experiments,
  routines,
  workoutExercises,
  workouts,
  workoutSets,
} from "@/lib/db/schema";
import { createCustomExercise } from "@/lib/exercises/repository";
import { genericCsvAdapter } from "@/lib/imports/adapters/generic-csv";
import { replabJsonAdapter } from "@/lib/imports/adapters/replab-json";
import { normalizeCsvHeader, parseCsvRecords } from "@/lib/imports/csv";
import { importAdapters, selectImportAdapter } from "@/lib/imports/registry";
import { commitImport, previewImport } from "@/lib/imports/service";
import { MAX_IMPORT_BYTES, type ImportPreview } from "@/lib/imports/types";
import { buildCsv, buildJson, type ExportWorkout } from "@/lib/privacy/export";
import { loadExportBundle } from "@/lib/privacy/service";
import { createRoutine } from "@/lib/routines/service";
import {
  finishWorkout,
  startWorkout,
  syncWorkout,
  type WorkoutMutationResult,
} from "@/lib/workouts/service";
import { createTestDb, createTestUser } from "./helpers/db";

function expectWorkoutOk(result: WorkoutMutationResult) {
  if (!result.ok) throw new Error(`${result.code}: ${result.error}`);
  return result.workout;
}

async function createCompletedWorkout(
  handle: DbHandle,
  user: { id: string; timezone: string },
  input: { title: string; exerciseId: string; load: number; reps: number; routineId?: string },
): Promise<string> {
  const started = await startWorkout(handle.db, user, { routineId: input.routineId });
  if (!started.ok) throw new Error(started.error);
  const completedAt = new Date().toISOString();
  const synced = expectWorkoutOk(
    await syncWorkout(handle.db, user.id, started.workoutId, {
      version: 1,
      mutationId: randomUUID(),
      title: input.title,
      exercises: [
        {
          id: randomUUID(),
          exerciseId: input.exerciseId,
          sets: [
            {
              id: randomUUID(),
              setType: "normal",
              actualLoadKg: input.load,
              actualReps: input.reps,
              actualRpe: 8,
              completedAt,
            },
          ],
        },
      ],
    }),
  );
  expectWorkoutOk(await finishWorkout(handle.db, user.id, started.workoutId, synced.version));
  return started.workoutId;
}

function testCsvCell(value: string): string {
  return /[",\r\n]/.test(value) || /^\s|\s$/.test(value)
    ? `"${value.replaceAll('"', '""')}"`
    : value;
}

function csvRow(values: string[]): string {
  return values.map(testCsvCell).join(",");
}

function parsePreview(response: Awaited<ReturnType<typeof previewImport>>): ImportPreview {
  if (!response.ok) throw new Error(`${response.error}: ${JSON.stringify(response.issues ?? [])}`);
  return response.preview;
}

describe("import adapters and CSV parser", () => {
  it("parses RFC 4180 quotes, commas, newlines and CRLF line endings", () => {
    const parsed = parseCsvRecords(
      '\uFEFFname,note\r\n"Doe, Jane","line 1\r\nline 2 with ""quotes"""\r\n\r\nPlain,value\n',
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.records).toEqual([
      { line: 1, fields: ["name", "note"] },
      { line: 2, fields: ["Doe, Jane", 'line 1\r\nline 2 with "quotes"'] },
      { line: 5, fields: ["Plain", "value"] },
    ]);
    expect(normalizeCsvHeader("  Sleep-Hours ")).toBe("sleep_hours");
  });

  it("rejects unterminated quotes and stray characters after closing quotes", () => {
    const unterminated = parseCsvRecords('date,exercise\n2026-01-01,"Bench\n');
    expect(unterminated.ok).toBe(false);
    if (!unterminated.ok) expect(unterminated.error).toMatch(/Unterminated/i);
    const stray = parseCsvRecords('a,b\n"x"y,z\n');
    expect(stray.ok).toBe(false);
    if (!stray.ok) expect(stray.error).toMatch(/Unexpected character/i);
  });

  it("detects adapters by extension/content and accepts explicit selection", () => {
    expect(importAdapters.map((adapter) => adapter.id)).toEqual(["replab-json", "generic-csv"]);
    expect(
      selectImportAdapter({ filename: "backup.json", content: '{"app":"RepLab"}' })?.id,
    ).toBe("replab-json");
    expect(
      selectImportAdapter({
        filename: "rows.csv",
        content: "date,exercise,reps\n2026-01-01,Bench,5\n",
      })?.id,
    ).toBe("generic-csv");
    expect(
      selectImportAdapter({
        filename: "upload.txt",
        content: "date,exercise\n2026-01-01,Bench\n",
      })?.id,
    ).toBe("generic-csv");
    expect(
      selectImportAdapter({ filename: "rows.csv", content: "x,y\n1,2\n" })?.id,
    ).toBe("generic-csv");
    expect(selectImportAdapter({ filename: "notes.txt", content: "hello" })).toBeNull();
    expect(
      selectImportAdapter({ filename: "x.txt", content: "hello", requested: "generic-csv" })?.id,
    ).toBe("generic-csv");
    expect(selectImportAdapter({ filename: "x.txt", content: "hello", requested: "xml" })).toBeNull();
    expect(replabJsonAdapter.format).toBe("json");
    expect(genericCsvAdapter.format).toBe("csv");
  });

  it("maps CSV local wall time into the exact UTC instant and enforces limits", () => {
    const content = csvRow([
      "date",
      "time",
      "timezone",
      "workout_title",
      "exercise",
      "metric",
      "convention",
      "reps",
    ]);
    const row = (date: string, time: string, timezone: string) =>
      csvRow([date, time, timezone, "Session", "Pull-up", "reps", "", "8"]);
    const parsed = genericCsvAdapter.parse(
      [content, row("2026-07-15", "18:30", "Europe/Prague")].join("\n"),
      { filename: "rows.csv", timezone: "UTC" },
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    // Prague summer time is UTC+2.
    expect(parsed.document.workouts[0].startAt).toBe("2026-07-15T16:30:00.000Z");

    const tooBig = genericCsvAdapter.parse(
      `${content}\n${row("2026-07-15", "18:30", "UTC")}\n${"x".repeat(MAX_IMPORT_BYTES)}`,
      { filename: "rows.csv", timezone: "UTC" },
    );
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) expect(tooBig.issues[0].message).toMatch(/at most.*bytes/i);
    const oversizedRowCount = genericCsvAdapter.parse(
      [content, ...Array.from({ length: 20_001 }, (_, index) => row(`2026-01-${String((index % 28) + 1).padStart(2, "0")}`, "12:00", "UTC"))].join("\n"),
      { filename: "rows.csv", timezone: "UTC" },
    );
    expect(oversizedRowCount.ok).toBe(false);
  });
});

describe("JSON export and import round trip", () => {
  let handle: DbHandle;
  let alice: Awaited<ReturnType<typeof createTestUser>>;
  let bob: Awaited<ReturnType<typeof createTestUser>>;

  beforeEach(async () => {
    handle = await createTestDb();
    alice = await createTestUser(handle, "alice-import@example.com", "Alice Source");
    bob = await createTestUser(handle, "bob-import@example.com", "Bob Target");
  });

  afterEach(async () => {
    await handle.close();
  });

  async function seedAliceExport() {
    const custom = await createCustomExercise(handle.db, alice.id, {
      name: "Cable fly",
      metric: "load",
      convention: "per_side",
      equipment: "Cable",
      primaryMuscles: ["Chest"],
      instructions: null,
    });
    const routineId = await createRoutine(handle.db, alice.id, {
      title: "Custom day",
      description: "Bench and cable fly",
      folder: "Base",
      exercises: [
        {
          exerciseId: "bench",
          restSeconds: 150,
          notes: "Paused",
          targets: [
            {
              setType: "normal",
              targetRepsMin: 5,
              targetRepsMax: 8,
              targetLoadKg: 80,
              targetRpe: 8,
              targetDurationSeconds: null,
              targetDistanceM: null,
            },
          ],
        },
        {
          exerciseId: custom.id,
          restSeconds: 90,
          notes: "Control the eccentric",
          targets: [
            {
              setType: "normal",
              targetRepsMin: 10,
              targetRepsMax: 15,
              targetLoadKg: 15,
              targetRpe: 9,
              targetDurationSeconds: null,
              targetDistanceM: null,
            },
          ],
        },
      ],
    });
    const workoutId = await createCompletedWorkout(handle, alice, {
      title: "Custom day",
      exerciseId: custom.id,
      load: 17.5,
      reps: 12,
      routineId,
    });
    await handle.db.insert(checkIns).values({
      id: randomUUID(),
      userId: alice.id,
      workoutId,
      capturedAt: new Date("2026-12-10T17:00:00.000Z"),
      sleepHours: 7.5,
      sleepQuality: 4,
      energy: 5,
      mealTimingMinutes: 90,
      mealStatus: "regular",
      caffeineUsed: true,
      caffeineMg: 120,
      stress: 2,
      hydrationFeeling: 4,
      soreness: 2,
      notes: 'Good day, "focused"',
      tags: ["morning", "lift"],
      retrospective: false,
      createdAt: new Date("2026-12-10T17:00:00.000Z"),
      updatedAt: new Date("2026-12-10T17:00:00.000Z"),
    });
    const now = new Date("2026-12-10T10:00:00.000Z");
    await handle.db.insert(consents).values({
      id: randomUUID(),
      userId: alice.id,
      purpose: "optional_context",
      version: "1",
      grantedAt: now,
      withdrawnAt: null,
    });
    await handle.db.insert(experiments).values({
      id: randomUUID(),
      userId: alice.id,
      title: "Sleep and bench",
      question: "Do I lift more after sleep?",
      factor: "sleep_hours",
      categories: { groups: ["7h+", "Under 7h"] },
      exerciseId: "bench",
      outcome: "e1rm",
      filters: null,
      targetN: 8,
      registrationVersion: 1,
      registeredAt: now,
      status: "active",
    });
    const bundle = await loadExportBundle(handle.db, alice.id, new Date("2026-12-18T09:30:00.000Z"));
    if (!bundle) throw new Error("Missing Alice export bundle");
    return { bundle, custom, routineId, workoutId };
  }

  it("previews without writing, imports into another account with new ids, and skips duplicates", async () => {
    const { bundle, custom: aliceCustom, routineId: aliceRoutineId, workoutId: aliceWorkoutId } =
      await seedAliceExport();
    const json = buildJson(bundle);

    expect(bundle.routines[0].exercises.map((exercise) => exercise.exerciseName)).toEqual([
      "Barbell bench press",
      "Cable fly",
    ]);

    const preview = parsePreview(
      await previewImport(handle.db, bob, {
        adapter: replabJsonAdapter,
        filename: "replab-export.json",
        content: json,
      }),
    );
    expect(preview.adapter.id).toBe("replab-json");
    expect(preview.counts.routines).toEqual({ total: 1, create: 1, duplicate: 0, skipped: 0 });
    expect(preview.counts.workouts).toEqual({ total: 1, create: 1, duplicate: 0, skipped: 0 });
    expect(preview.counts.checkIns).toEqual({ total: 1, create: 1, duplicate: 0, skipped: 0 });
    expect(preview.counts.exercises.resolved).toBeGreaterThanOrEqual(1);
    expect(preview.counts.exercises.toCreate).toEqual(["Cable fly"]);
    expect(preview.canCommit).toBe(true);
    expect(preview.consentNotice).toMatch(/optional-context consent/i);
    expect(preview.unsupported.map((section) => section.section).sort()).toEqual([
      "consents",
      "experiments",
    ]);
    expect(preview.unsupported.find((section) => section.section === "experiments")?.count).toBe(1);
    expect(preview.workouts[0]).toMatchObject({
      title: "Custom day",
      hasCheckIn: true,
      action: "create",
      exerciseCount: 1,
      setCount: 1,
    });

    // Preview must not write anything for Bob or touch Alice.
    expect(await handle.db.select().from(routines).where(eq(routines.userId, bob.id))).toHaveLength(0);
    expect(await handle.db.select().from(workouts).where(eq(workouts.userId, bob.id))).toHaveLength(0);
    expect(await handle.db.select().from(checkIns).where(eq(checkIns.userId, bob.id))).toHaveLength(0);
    expect(await handle.db.select().from(consents).where(eq(consents.userId, bob.id))).toHaveLength(0);
    expect(
      await handle.db
        .select()
        .from(exercises)
        .where(and(eq(exercises.ownerId, bob.id), eq(exercises.name, "Cable fly"))),
    ).toHaveLength(0);

    const firstCommit = await commitImport(handle.db, bob, {
      adapter: replabJsonAdapter,
      filename: "replab-export.json",
      content: json,
    });
    expect(firstCommit.ok).toBe(true);
    if (!firstCommit.ok) return;
    expect(firstCommit.result.counts).toMatchObject({
      routinesCreated: 1,
      workoutsCreated: 1,
      checkInsCreated: 1,
      routinesSkippedDuplicates: 0,
      workoutsSkippedDuplicates: 0,
      checkInsSkippedDuplicates: 0,
      exercisesCreated: ["Cable fly"],
    });
    expect(firstCommit.result.consentRecorded).toBe(true);

    const bobRoutines = await handle.db.select().from(routines).where(eq(routines.userId, bob.id));
    expect(bobRoutines).toHaveLength(1);
    expect(bobRoutines[0].id).not.toBe(aliceRoutineId);
    const bobWorkouts = await handle.db.select().from(workouts).where(eq(workouts.userId, bob.id));
    expect(bobWorkouts).toHaveLength(1);
    expect(bobWorkouts[0].id).not.toBe(aliceWorkoutId);
    expect(bobWorkouts[0].sourceRoutineId).toBe(bobRoutines[0].id);
    expect(bobWorkouts[0].status).toBe("completed");

    const bobCustom = await handle.db
      .select()
      .from(exercises)
      .where(and(eq(exercises.ownerId, bob.id), eq(exercises.name, "Cable fly")));
    expect(bobCustom).toHaveLength(1);
    expect(bobCustom[0].id).not.toBe(aliceCustom.id);
    expect(bobCustom[0]).toMatchObject({
      metric: "load",
      convention: "per_side",
      equipment: "Cable",
    });

    const bobWorkoutExercises = await handle.db
      .select()
      .from(workoutExercises)
      .where(eq(workoutExercises.workoutId, bobWorkouts[0].id));
    expect(bobWorkoutExercises).toHaveLength(1);
    expect(bobWorkoutExercises[0].exerciseId).toBe(bobCustom[0].id);
    expect(bobWorkoutExercises[0].snapshot).toMatchObject({
      name: "Cable fly",
      metric: "load",
      convention: "per_side",
    });
    const bobSets = await handle.db
      .select()
      .from(workoutSets)
      .where(eq(workoutSets.workoutExerciseId, bobWorkoutExercises[0].id));
    expect(bobSets).toHaveLength(1);
    expect(bobSets[0]).toMatchObject({ actualLoadKg: 17.5, actualReps: 12, setIndex: 0 });

    const bobCheckIns = await handle.db.select().from(checkIns).where(eq(checkIns.userId, bob.id));
    expect(bobCheckIns).toHaveLength(1);
    expect(bobCheckIns[0]).toMatchObject({
      workoutId: bobWorkouts[0].id,
      sleepHours: 7.5,
      energy: 5,
      caffeineUsed: true,
      caffeineMg: 120,
      mealStatus: "regular",
      notes: 'Good day, "focused"',
      tags: ["morning", "lift"],
    });
    const bobConsents = await handle.db.select().from(consents).where(eq(consents.userId, bob.id));
    expect(bobConsents).toHaveLength(1);
    expect(bobConsents[0].withdrawnAt).toBeNull();

    // Alice's records remain untouched.
    expect(await handle.db.select().from(routines).where(eq(routines.userId, alice.id))).toHaveLength(1);
    expect(await handle.db.select().from(workouts).where(eq(workouts.userId, alice.id))).toHaveLength(1);
    expect(await handle.db.select().from(checkIns).where(eq(checkIns.userId, alice.id))).toHaveLength(1);

    // A repeat preview sees only duplicates and cannot commit.
    const repeatPreview = parsePreview(
      await previewImport(handle.db, bob, {
        adapter: replabJsonAdapter,
        filename: "replab-export.json",
        content: json,
      }),
    );
    expect(repeatPreview.counts.routines).toEqual({ total: 1, create: 0, duplicate: 1, skipped: 0 });
    expect(repeatPreview.counts.workouts).toEqual({ total: 1, create: 0, duplicate: 1, skipped: 0 });
    expect(repeatPreview.counts.checkIns).toEqual({ total: 1, create: 0, duplicate: 1, skipped: 0 });
    expect(repeatPreview.canCommit).toBe(false);

    const repeatCommit = await commitImport(handle.db, bob, {
      adapter: replabJsonAdapter,
      filename: "replab-export.json",
      content: json,
    });
    expect(repeatCommit.ok).toBe(true);
    if (!repeatCommit.ok) return;
    expect(repeatCommit.result.counts).toMatchObject({
      routinesCreated: 0,
      routinesSkippedDuplicates: 1,
      workoutsCreated: 0,
      workoutsSkippedDuplicates: 1,
      checkInsCreated: 0,
      checkInsSkippedDuplicates: 1,
      exercisesCreated: [],
    });
    expect(await handle.db.select().from(routines).where(eq(routines.userId, bob.id))).toHaveLength(1);
    expect(await handle.db.select().from(workouts).where(eq(workouts.userId, bob.id))).toHaveLength(1);
    expect(await handle.db.select().from(checkIns).where(eq(checkIns.userId, bob.id))).toHaveLength(1);

    // Re-export from the target account contains imported records under new ids and no source data.
    const bobBundle = await loadExportBundle(handle.db, bob.id, new Date("2026-12-19T12:00:00.000Z"));
    expect(bobBundle).not.toBeNull();
    if (!bobBundle) return;
    expect(bobBundle.counts).toMatchObject({ routines: 1, workouts: 1, checkIns: 1, experiments: 0 });
    const bobJson = buildJson(bobBundle);
    expect(bobJson).not.toContain(alice.email);
    expect(bobJson).not.toContain(aliceRoutineId);
    expect(bobJson).not.toContain(aliceWorkoutId);
    expect(bobJson).not.toContain(aliceCustom.id);
    expect(bobBundle.workouts[0].exercises[0].snapshot.name).toBe("Cable fly");
    expect(bobBundle.workouts[0].exercises[0].exerciseId).toBe(bobCustom[0].id);

    // New CSV datasets carry routine exercise metadata and a session summary.
    const routineCsv = buildCsv(bundle, "routines");
    expect(routineCsv).toContain("exercise_name");
    expect(routineCsv).toContain("Cable fly");
    expect(routineCsv).toContain("target_load_kg");
    const sessionCsv = parseSessionCsv(buildCsv(bundle, "sessions"));
    expect(sessionCsv.header).toContain("duration_seconds");
    expect(sessionCsv.header).toContain("working_sets");
    expect(sessionCsv.header).toContain("check_in_id");
    expect(sessionCsv.rows).toHaveLength(1);
    const row = sessionCsv.rows[0];
    expect(row[sessionCsv.header.indexOf("workout_title")]).toBe("Custom day");
    expect(row[sessionCsv.header.indexOf("working_sets")]).toBe("1");
    expect(row[sessionCsv.header.indexOf("completed_sets")]).toBe("1");
    expect(row[sessionCsv.header.indexOf("volume_load_kg")]).toBe("210");
    expect(row[sessionCsv.header.indexOf("check_in_id")]).toBe(bobBundle ? bundle.checkIns[0].id : "");
  });

  it("reports unsupported active/abandoned workouts and legacy routines without metadata", async () => {
    const { bundle } = await seedAliceExport();
    const abandoned: ExportWorkout = {
      ...bundle.workouts[0],
      id: randomUUID(),
      title: "Abandoned session",
      status: "abandoned",
      endAt: null,
      exercises: [],
    };
    const modified = {
      ...bundle,
      workouts: [...bundle.workouts, abandoned],
      checkIns: [],
      experiments: [],
      consents: [],
    };
    const preview = parsePreview(
      await previewImport(handle.db, bob, {
        adapter: replabJsonAdapter,
        filename: "with-abandoned.json",
        content: JSON.stringify(modified),
      }),
    );
    expect(preview.counts.workouts.create).toBe(1);
    expect(
      preview.unsupported.find((section) => section.section === "workouts"),
    ).toMatchObject({ count: 1, label: "Active or abandoned workouts" });

    const legacyRoutineFile = {
      app: "RepLab",
      schemaVersion: "1",
      exportedAt: "2026-12-18T09:30:00.000Z",
      user: { id: "source-user", name: "Source", email: "source@example.com", timezone: "UTC", units: "kg" },
      counts: { routines: 1, workouts: 0, checkIns: 0, experiments: 0, consents: 0 },
      routines: [
        {
          id: "legacy-routine",
          title: "Legacy routine",
          description: null,
          folder: null,
          archivedAt: null,
          createdAt: "2026-01-01T10:00:00.000Z",
          updatedAt: "2026-01-01T10:00:00.000Z",
          exercises: [
            {
              id: "legacy-exercise",
              exerciseId: "another-accounts-custom-id",
              position: 0,
              restSeconds: null,
              notes: null,
              sets: [],
            },
          ],
        },
      ],
      workouts: [],
      checkIns: [],
      experiments: [],
      consents: [],
    };
    const legacyPreview = parsePreview(
      await previewImport(handle.db, bob, {
        adapter: replabJsonAdapter,
        filename: "legacy.json",
        content: JSON.stringify(legacyRoutineFile),
      }),
    );
    expect(legacyPreview.counts.routines).toEqual({ total: 1, create: 0, duplicate: 0, skipped: 1 });
    expect(legacyPreview.canCommit).toBe(false);
    expect(legacyPreview.warnings.join(" ")).toMatch(/Legacy routine.*skipped/i);
  });

  it("rejects wrong apps, schema versions and malformed JSON with actionable issues", async () => {
    const wrongVersion = await previewImport(handle.db, bob, {
      adapter: replabJsonAdapter,
      filename: "future.json",
      content: JSON.stringify({ app: "RepLab", schemaVersion: "2", routines: [], workouts: [], checkIns: [] }),
    });
    expect(wrongVersion.ok).toBe(false);
    if (!wrongVersion.ok) {
      expect(wrongVersion.issues?.some((issue) => issue.path === "schemaVersion")).toBe(true);
    }
    const wrongApp = await previewImport(handle.db, bob, {
      adapter: replabJsonAdapter,
      filename: "other.json",
      content: JSON.stringify({ app: "OtherApp", schemaVersion: "1" }),
    });
    expect(wrongApp.ok).toBe(false);
    if (!wrongApp.ok) {
      expect(wrongApp.issues?.some((issue) => issue.path === "app")).toBe(true);
    }
    const malformed = await commitImport(handle.db, bob, {
      adapter: replabJsonAdapter,
      filename: "broken.json",
      content: "{not json",
    });
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) expect(malformed.issues?.[0].message).toMatch(/not valid JSON/i);
  });
});

function parseSessionCsv(text: string): { header: string[]; rows: string[][] } {
  const parsed = parseCsvRecords(text);
  if (!parsed.ok) throw new Error(parsed.error);
  const [headerRecord, ...rest] = parsed.records;
  return { header: headerRecord.fields, rows: rest.map((record) => record.fields) };
}

describe("generic CSV import", () => {
  let handle: DbHandle;
  let bob: Awaited<ReturnType<typeof createTestUser>>;

  beforeEach(async () => {
    handle = await createTestDb();
    bob = await createTestUser(handle, "csv-target@example.com", "CSV Target");
  });

  afterEach(async () => {
    await handle.close();
  });

  function buildWorkoutCsv(): string {
    const headers = [
      "date",
      "time",
      "timezone",
      "workout_title",
      "exercise",
      "exercise_id",
      "metric",
      "convention",
      "equipment",
      "set_type",
      "set_index",
      "load_kg",
      "reps",
      "rpe",
      "duration_seconds",
      "completed",
      "rest_seconds",
      "notes",
      "sleep_hours",
      "energy",
      "caffeine_used",
      "caffeine_mg",
      "checkin_tags",
      "unknown_column",
    ];
    const blank = (overrides: Record<string, string>) =>
      csvRow(headers.map((header) => overrides[header] ?? ""));
    return [
      csvRow(headers),
      blank({
        date: "2026-11-02",
        time: "18:00",
        timezone: "UTC",
        workout_title: 'Upper, "A"',
        exercise: "Barbell bench press",
        exercise_id: "bench",
        metric: "load",
        convention: "total",
        equipment: "Barbell",
        set_type: "warmup",
        set_index: "0",
        load_kg: "40",
        reps: "5",
        completed: "true",
        rest_seconds: "120",
        sleep_hours: "7.5",
        energy: "4",
        caffeine_used: "true",
        caffeine_mg: "120",
        checkin_tags: "lift, morning",
        unknown_column: "ignored",
      }),
      blank({
        date: "2026-11-02",
        time: "18:00",
        timezone: "UTC",
        workout_title: 'Upper, "A"',
        exercise: "Barbell bench press",
        exercise_id: "bench",
        metric: "load",
        convention: "total",
        equipment: "Barbell",
        set_type: "normal",
        set_index: "1",
        load_kg: "80",
        reps: "5",
        rpe: "8",
        completed: "true",
        rest_seconds: "120",
        notes: 'felt "easy"',
      }),
      blank({
        date: "2026-11-02",
        time: "18:00",
        timezone: "UTC",
        workout_title: 'Upper, "A"',
        exercise: "Zercher carry",
        metric: "load",
        convention: "total",
        equipment: "Barbell",
        set_type: "normal",
        set_index: "2",
        load_kg: "70",
        reps: "10",
        rpe: "8",
        completed: "true",
      }),
      blank({
        date: "2026-11-02",
        time: "18:00",
        timezone: "UTC",
        workout_title: 'Upper, "A"',
        exercise: "Plank",
        metric: "duration",
        equipment: "Bodyweight",
        set_type: "normal",
        set_index: "0",
        duration_seconds: "60",
        completed: "true",
      }),
    ].join("\r\n");
  }

  it("imports quoted CSV rows, creates an unknown exercise once and resolves built-ins", async () => {
    const csv = buildWorkoutCsv();
    const preview = parsePreview(
      await previewImport(handle.db, bob, {
        adapter: genericCsvAdapter,
        filename: "tracker.csv",
        content: csv,
      }),
    );
    expect(preview.adapter.id).toBe("generic-csv");
    expect(preview.counts.workouts).toEqual({ total: 1, create: 1, duplicate: 0, skipped: 0 });
    expect(preview.counts.exercises.toCreate).toEqual(["Zercher carry"]);
    expect(preview.counts.exercises.resolved).toBeGreaterThanOrEqual(2);
    expect(preview.warnings.join(" ")).toMatch(/unknown_column/);
    expect(preview.workouts[0]).toMatchObject({
      title: 'Upper, "A"',
      exerciseCount: 3,
      setCount: 4,
      hasCheckIn: true,
      action: "create",
    });
    expect(await handle.db.select().from(workouts).where(eq(workouts.userId, bob.id))).toHaveLength(0);

    const committed = await commitImport(handle.db, bob, {
      adapter: genericCsvAdapter,
      filename: "tracker.csv",
      content: csv,
    });
    expect(committed.ok).toBe(true);
    if (!committed.ok) return;
    expect(committed.result.counts).toMatchObject({
      routinesCreated: 0,
      workoutsCreated: 1,
      checkInsCreated: 1,
      exercisesCreated: ["Zercher carry"],
    });
    expect(committed.result.consentRecorded).toBe(true);

    const [workout] = await handle.db.select().from(workouts).where(eq(workouts.userId, bob.id));
    expect(workout.title).toBe('Upper, "A"');
    expect(workout.startAt.toISOString()).toBe("2026-11-02T18:00:00.000Z");
    expect(workout.endAt).toBeNull();
    expect(workout.status).toBe("completed");

    const custom = await handle.db
      .select()
      .from(exercises)
      .where(and(eq(exercises.ownerId, bob.id), eq(exercises.name, "Zercher carry")));
    expect(custom).toHaveLength(1);
    expect(custom[0]).toMatchObject({ metric: "load", convention: "total", equipment: "Barbell" });

    const workoutExerciseRows = await handle.db
      .select()
      .from(workoutExercises)
      .where(eq(workoutExercises.workoutId, workout.id));
    expect(workoutExerciseRows).toHaveLength(3);
    const benchExercise = workoutExerciseRows.find((row) => row.snapshot.name === "Barbell bench press");
    expect(benchExercise?.exerciseId).toBe("bench");
    expect(benchExercise?.restSeconds).toBe(120);
    const customExercise = workoutExerciseRows.find((row) => row.snapshot.name === "Zercher carry");
    expect(customExercise?.exerciseId).toBe(custom[0].id);
    const plankExercise = workoutExerciseRows.find((row) => row.snapshot.name === "Plank");
    expect(plankExercise?.exerciseId).toBe("plank");
    expect(plankExercise?.snapshot).toMatchObject({ metric: "duration", convention: null });

    const benchSets = (
      await handle.db
        .select()
        .from(workoutSets)
        .where(eq(workoutSets.workoutExerciseId, benchExercise!.id))
    ).sort((a, b) => a.setIndex - b.setIndex);
    expect(benchSets).toHaveLength(2);
    expect(benchSets[0]).toMatchObject({
      setIndex: 0,
      setType: "warmup",
      actualLoadKg: 40,
      actualReps: 5,
      actualRpe: null,
    });
    expect(benchSets[1]).toMatchObject({
      setIndex: 1,
      setType: "normal",
      actualLoadKg: 80,
      actualReps: 5,
      actualRpe: 8,
      note: 'felt "easy"',
    });
    expect(benchSets[1].completedAt?.toISOString()).toBe("2026-11-02T18:00:00.000Z");

    const plankSets = await handle.db
      .select()
      .from(workoutSets)
      .where(eq(workoutSets.workoutExerciseId, plankExercise!.id));
    expect(plankSets).toHaveLength(1);
    expect(plankSets[0]).toMatchObject({
      durationSeconds: 60,
      actualLoadKg: null,
      actualReps: null,
      setIndex: 0,
    });

    const [checkIn] = await handle.db.select().from(checkIns).where(eq(checkIns.userId, bob.id));
    expect(checkIn).toMatchObject({
      workoutId: workout.id,
      sleepHours: 7.5,
      energy: 4,
      caffeineUsed: true,
      caffeineMg: 120,
      tags: ["lift", "morning"],
    });

    // Re-importing the same file skips the workout and attached check-in as duplicates.
    const duplicatePreview = parsePreview(
      await previewImport(handle.db, bob, {
        adapter: genericCsvAdapter,
        filename: "tracker.csv",
        content: csv,
      }),
    );
    expect(duplicatePreview.counts.workouts).toEqual({ total: 1, create: 0, duplicate: 1, skipped: 0 });
    expect(duplicatePreview.canCommit).toBe(false);
    const repeat = await commitImport(handle.db, bob, {
      adapter: genericCsvAdapter,
      filename: "tracker.csv",
      content: csv,
    });
    expect(repeat.ok).toBe(true);
    if (!repeat.ok) return;
    expect(repeat.result.counts).toMatchObject({
      workoutsCreated: 0,
      workoutsSkippedDuplicates: 1,
      checkInsCreated: 0,
      checkInsSkippedDuplicates: 1,
    });
    expect(await handle.db.select().from(workouts).where(eq(workouts.userId, bob.id))).toHaveLength(1);
    expect(await handle.db.select().from(checkIns).where(eq(checkIns.userId, bob.id))).toHaveLength(1);
    expect(
      await handle.db
        .select()
        .from(exercises)
        .where(and(eq(exercises.ownerId, bob.id), eq(exercises.name, "Zercher carry"))),
    ).toHaveLength(1);
  });

  it("keeps incomplete sets, defaults, explicit workout ids and zero values distinct from blank", async () => {
    const csv = [
      "date,workout_id,workout_title,exercise,set_type,load_kg,reps,duration_seconds,completed,rest_seconds",
      "2026-11-03T08:00:00Z,w-1,Morning,Plank,normal,,,0,true,60",
      "2026-11-03T08:00:00Z,w-1,Morning,Plank,normal,,,,false,60",
      "2026-11-03T08:00:00Z,w-1,Morning,Barbell bench press,normal,0,0,,true,",
    ].join("\n");
    const preview = parsePreview(
      await previewImport(handle.db, bob, {
        adapter: genericCsvAdapter,
        filename: "edge.csv",
        content: csv,
      }),
    );
    expect(preview.counts.workouts.create).toBe(1);
    // Duration inference is group-level, so Plank resolves to the built-in exercise.
    expect(preview.counts.exercises.toCreate).toEqual([]);
    const committed = await commitImport(handle.db, bob, {
      adapter: genericCsvAdapter,
      filename: "edge.csv",
      content: csv,
    });
    expect(committed.ok).toBe(true);
    if (!committed.ok) return;
    expect(committed.result.counts.workoutsCreated).toBe(1);

    const [workout] = await handle.db.select().from(workouts).where(eq(workouts.userId, bob.id));
    expect(workout.title).toBe("Morning");
    const workoutExerciseRows = await handle.db
      .select()
      .from(workoutExercises)
      .where(eq(workoutExercises.workoutId, workout.id));
    const plank = workoutExerciseRows.find((row) => row.snapshot.name === "Plank");
    expect(plank).toBeDefined();
    expect(plank!.exerciseId).toBe("plank");
    const plankSets = (
      await handle.db
        .select()
        .from(workoutSets)
        .where(eq(workoutSets.workoutExerciseId, plank!.id))
    ).sort((a, b) => a.setIndex - b.setIndex);
    expect(plankSets).toHaveLength(2);
    expect(plankSets[0]).toMatchObject({ durationSeconds: 0, completedAt: expect.any(Date) });
    expect(plankSets[1]).toMatchObject({ durationSeconds: null, completedAt: null });

    const bench = workoutExerciseRows.find((row) => row.snapshot.name === "Barbell bench press");
    const benchSet = (
      await handle.db
        .select()
        .from(workoutSets)
        .where(eq(workoutSets.workoutExerciseId, bench!.id))
    )[0];
    expect(benchSet).toMatchObject({ actualLoadKg: 0, actualReps: 0, actualRpe: null });
    expect(benchSet.completedAt).not.toBeNull();
  });

  it("rejects conflicting or invalid CSV rows before saving anything", async () => {
    const conflicting = [
      "date,workout_title,exercise,load_kg,reps,sleep_hours,energy",
      "2026-11-02,Session,Barbell bench press,80,5,8,4",
      "2026-11-02,Session,Barbell bench press,82,5,6,4",
    ].join("\n");
    const conflictPreview = await previewImport(handle.db, bob, {
      adapter: genericCsvAdapter,
      filename: "conflict.csv",
      content: conflicting,
    });
    expect(conflictPreview.ok).toBe(false);
    if (!conflictPreview.ok) {
      expect(conflictPreview.issues?.some((issue) => /Conflicting sleep_hours/.test(issue.message))).toBe(
        true,
      );
    }
    const conflictCommit = await commitImport(handle.db, bob, {
      adapter: genericCsvAdapter,
      filename: "conflict.csv",
      content: conflicting,
    });
    expect(conflictCommit.ok).toBe(false);

    const invalidCases = [
      "date,exercise\n2026-11-02,Barbell bench press\n", // completed set with no result
      "date,exercise,load_kg,reps\nnot-a-date,Barbell bench press,80,5\n",
      "date,exercise,load_kg,reps\n2026-11-02,Barbell bench press,heavy,5\n",
      "date,exercise,set_type,reps\n2026-11-02,Pull-up,explosive,8\n",
      'date,exercise,notes\n2026-11-02,Pull-up,"unterminated\n',
      "exercise,reps\nPull-up,8\n", // missing date column
      "date,date,exercise\n2026-11-02,2026-11-02,Pull-up\n", // duplicate header
      "date,exercise\n2026-11-02,\n", // missing exercise
    ];
    for (const content of invalidCases) {
      const result = await previewImport(handle.db, bob, {
        adapter: genericCsvAdapter,
        filename: "invalid.csv",
        content,
      });
      expect(result.ok, content).toBe(false);
    }
    expect(await handle.db.select().from(workouts).where(eq(workouts.userId, bob.id))).toHaveLength(0);
    expect(await handle.db.select().from(checkIns).where(eq(checkIns.userId, bob.id))).toHaveLength(0);
    expect(
      await handle.db.select().from(exercises).where(eq(exercises.ownerId, bob.id)),
    ).toHaveLength(0);
  });
});
