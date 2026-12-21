import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import type { DbHandle } from "@/lib/db";
import {
  accounts,
  checkIns,
  consents,
  experimentObservations,
  experiments,
  experimentVersions,
  routineExercises,
  routines,
  routineSets,
  sessions,
  users,
  workoutExercises,
  workouts,
  workoutSets,
} from "@/lib/db/schema";
import {
  getOptionalContextConsent,
  grantOptionalContextConsent,
  withdrawOptionalContextConsent,
} from "@/lib/context/consent";
import { upsertWorkoutCheckIn } from "@/lib/context/check-ins";
import { createRoutine, type RoutineWriteInput } from "@/lib/routines/service";
import {
  buildCsv,
  buildJson,
  csvEscape,
  exportFilename,
  type ExportBundle,
} from "@/lib/privacy/export";
import {
  deleteAccount,
  deleteAllCheckIns,
  getPrivacyOverview,
  loadExportBundle,
} from "@/lib/privacy/service";
import {
  finishWorkout,
  startWorkout,
  syncWorkout,
  type WorkoutMutationResult,
} from "@/lib/workouts/service";
import { createTestDb, createTestUser } from "./helpers/db";

function setInput(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    setType: "normal" as const,
    ...overrides,
  };
}

function exerciseInput(exerciseId: string, sets: Record<string, unknown>[]) {
  return { id: randomUUID(), exerciseId, sets };
}

function expectWorkoutOk(result: WorkoutMutationResult) {
  if (!result.ok) throw new Error(`${result.code}: ${result.error}`);
  return result.workout;
}

async function createCompletedWorkout(
  handle: DbHandle,
  user: { id: string; timezone: string },
  options: { title: string; notes: string; load?: number } = {
    title: "Bench session",
    notes: "Slept well, ate light",
  },
): Promise<string> {
  const started = await startWorkout(handle.db, user);
  if (!started.ok) throw new Error(started.error);
  const workoutId = started.workoutId;
  const completedAt = new Date().toISOString();
  const synced = expectWorkoutOk(
    await syncWorkout(handle.db, user.id, workoutId, {
      version: 1,
      mutationId: randomUUID(),
      title: options.title,
      exercises: [
        exerciseInput("bench", [
          setInput({
            actualLoadKg: options.load ?? 80,
            actualReps: 5,
            completedAt,
          }),
        ]),
      ],
    }),
  );
  const checkIn = await upsertWorkoutCheckIn(handle.db, user.id, workoutId, {
    sleepHours: 8,
    energy: 4,
    caffeineUsed: true,
    caffeineMg: 120,
    notes: options.notes,
    tags: "Chest day, Morning",
  });
  if (!checkIn.ok) throw new Error(checkIn.error);
  expectWorkoutOk(await finishWorkout(handle.db, user.id, workoutId, synced.version));
  return workoutId;
}

function routinePlan(): RoutineWriteInput {
  return {
    title: "Push day",
    description: "Bench focused",
    folder: "Base",
    exercises: [
      {
        exerciseId: "bench",
        restSeconds: 150,
        notes: "Paused reps",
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
    ],
  };
}

async function seedExperiment(
  handle: DbHandle,
  userId: string,
  workoutId: string,
): Promise<string> {
  const experimentId = randomUUID();
  const now = new Date();
  await handle.db.insert(experiments).values({
    id: experimentId,
    userId,
    title: "Sleep and bench",
    question: "How does sleep relate to bench e1RM?",
    factor: "sleep_hours",
    categories: { groups: ["7 h or more", "Under 7 h"], description: "Sleep duration" },
    exerciseId: "bench",
    outcome: "e1rm",
    filters: { routine: "all", position: "all" },
    targetN: 10,
    dateRangeStart: new Date("2020-01-01T00:00:00.000Z"),
    dateRangeEnd: new Date("2030-01-01T23:59:59.999Z"),
    registrationVersion: 1,
    registeredAt: now,
    status: "active",
    createdAt: now,
    updatedAt: now,
  });
  await handle.db.insert(experimentVersions).values({
    id: randomUUID(),
    experimentId,
    version: 1,
    criteria: {
      factor: "sleep_hours",
      categories: ["7 h or more", "Under 7 h"],
      exerciseKey: "bench|load|total",
      exerciseName: "Barbell bench press",
      metric: "load",
      convention: "total",
      outcome: "e1rm",
      filters: { routine: "all", position: "all" },
      targetN: 10,
      dateRangeStart: "2020-01-01",
      dateRangeEnd: "2030-01-01",
      timezone: "UTC",
    },
    createdAt: now,
  });
  await handle.db.insert(experimentObservations).values({
    id: randomUUID(),
    experimentId,
    workoutId,
    criteriaVersion: 1,
    included: true,
    reason: null,
    createdAt: now,
  });
  return experimentId;
}

function parseCsv(content: string): string[][] {
  return content
    .trimEnd()
    .split("\r\n")
    .map((line) => {
      const cells: string[] = [];
      let current = "";
      let quoted = false;
      for (let index = 0; index < line.length; index += 1) {
        const char = line[index];
        if (quoted) {
          if (char === '"' && line[index + 1] === '"') {
            current += '"';
            index += 1;
          } else if (char === '"') {
            quoted = false;
          } else {
            current += char;
          }
        } else if (char === '"') {
          quoted = true;
        } else if (char === ",") {
          cells.push(current);
          current = "";
        } else {
          current += char;
        }
      }
      cells.push(current);
      return cells;
    });
}

describe("privacy exports and optional context consent", () => {
  let handle: DbHandle;
  let alice: Awaited<ReturnType<typeof createTestUser>>;
  let bob: Awaited<ReturnType<typeof createTestUser>>;

  beforeEach(async () => {
    handle = await createTestDb();
    alice = await createTestUser(handle, "alice@example.com", "Alice Lifter");
    bob = await createTestUser(handle, "bob@example.com", "Bob Lifter");
  });

  afterEach(async () => {
    await handle.close();
  });

  it("builds a versioned, user-scoped JSON and CSV export without auth secrets", async () => {
    await handle.db
      .update(users)
      .set({ weeklySessionGoal: 4 })
      .where(eq(users.id, alice.id));
    const aliceRoutineId = await createRoutine(handle.db, alice.id, routinePlan());
    const aliceWorkoutId = await createCompletedWorkout(handle, alice, {
      title: "Alice bench",
      notes: 'Slept well, "focused"\nsecond line',
    });
    const aliceExperimentId = await seedExperiment(handle, alice.id, aliceWorkoutId);

    const bobRoutineId = await createRoutine(handle.db, bob.id, {
      ...routinePlan(),
      title: "Bob routine",
    });
    const bobWorkoutId = await createCompletedWorkout(handle, bob, {
      title: "Bob secret workout",
      notes: "Bob private note",
    });

    const exportedAt = new Date("2026-12-18T09:30:00.000Z");
    const bundle = await loadExportBundle(handle.db, alice.id, exportedAt);
    expect(bundle).not.toBeNull();
    if (!bundle) return;

    expect(bundle.app).toBe("RepLab");
    expect(bundle.schemaVersion).toBe("1");
    expect(bundle.exportedAt).toBe(exportedAt.toISOString());
    expect(bundle.user).toMatchObject({
      id: alice.id,
      name: "Alice Lifter",
      email: "alice@example.com",
      timezone: "UTC",
      units: "kg",
      weeklySessionGoal: 4,
    });
    expect(bundle.counts).toEqual({
      routines: 1,
      workouts: 1,
      checkIns: 1,
      experiments: 1,
      consents: 1,
    });
    expect(bundle.routines).toHaveLength(1);
    expect(bundle.routines[0]).toMatchObject({
      id: aliceRoutineId,
      title: "Push day",
      exercises: [
        expect.objectContaining({
          exerciseId: "bench",
          sets: [expect.objectContaining({ targetRepsMin: 5, targetLoadKg: 80 })],
        }),
      ],
    });
    expect(bundle.workouts).toHaveLength(1);
    expect(bundle.workouts[0]).toMatchObject({
      id: aliceWorkoutId,
      title: "Alice bench",
      status: "completed",
      exercises: [
        expect.objectContaining({
          exerciseId: "bench",
          sets: [expect.objectContaining({ actualLoadKg: 80, actualReps: 5, completedAt: expect.any(String) })],
        }),
      ],
    });
    expect(bundle.checkIns[0]).toMatchObject({
      workoutId: aliceWorkoutId,
      sleepHours: 8,
      energy: 4,
      caffeineUsed: true,
      caffeineMg: 120,
      tags: ["Chest day", "Morning"],
    });
    expect(bundle.experiments[0]).toMatchObject({
      id: aliceExperimentId,
      title: "Sleep and bench",
      versions: [expect.objectContaining({ version: 1, criteria: expect.objectContaining({ outcome: "e1rm" }) })],
      observations: [expect.objectContaining({ workoutId: aliceWorkoutId, included: true })],
    });
    expect(bundle.consents[0]).toMatchObject({
      purpose: "optional_context",
      version: "1",
      withdrawnAt: null,
    });

    // Ownership isolation: no Bob ids, notes or email leak into Alice's export.
    const json = buildJson(bundle);
    expect(JSON.parse(json)).toEqual(bundle);
    expect(json).not.toContain(bob.id);
    expect(json).not.toContain(bobRoutineId);
    expect(json).not.toContain(bobWorkoutId);
    expect(json).not.toContain("Bob secret workout");
    expect(json).not.toContain("Bob private note");
    expect(json).not.toContain("bob@example.com");
    expect(json).not.toMatch(/"password"|"accessToken"|"refreshToken"|"sessionToken"/i);

    const bobBundle = await loadExportBundle(handle.db, bob.id, exportedAt);
    expect(bobBundle?.workouts.map((workout) => workout.id)).toEqual([bobWorkoutId]);
    expect(bobBundle?.routines.map((routine) => routine.id)).toEqual([bobRoutineId]);
    expect(bobBundle?.experiments).toHaveLength(0);
    expect(buildJson(bobBundle as ExportBundle)).not.toContain(alice.email);

    // CSV workout rows join exercises and sets, with no Bob rows.
    const workoutCsv = buildCsv(bundle, "workouts");
    const workoutRows = parseCsv(workoutCsv);
    expect(workoutRows[0]).toContain("workout_id");
    expect(workoutRows[0]).toContain("actual_load_kg");
    expect(workoutRows).toHaveLength(2);
    const workoutHeader = workoutRows[0];
    const workoutRow = workoutRows[1];
    expect(workoutRow[workoutHeader.indexOf("workout_id")]).toBe(aliceWorkoutId);
    expect(workoutRow[workoutHeader.indexOf("exercise_name")]).toBe("Barbell bench press");
    expect(workoutRow[workoutHeader.indexOf("actual_load_kg")]).toBe("80");
    expect(workoutRow[workoutHeader.indexOf("actual_reps")]).toBe("5");
    expect(workoutCsv).not.toContain("Bob");

    // Check-in CSV preserves quotes and newlines through CSV escaping.
    const checkInCsv = buildCsv(bundle, "check-ins");
    const checkInRows = parseCsv(checkInCsv);
    const checkInHeader = checkInRows[0];
    expect(checkInRows[1][checkInHeader.indexOf("notes")]).toBe(
      'Slept well, "focused"\nsecond line',
    );
    expect(checkInRows[1][checkInHeader.indexOf("tags")]).toBe("Chest day|Morning");
    expect(checkInCsv).not.toContain("Bob private note");

    const experimentRows = parseCsv(buildCsv(bundle, "experiments"));
    expect(experimentRows).toHaveLength(2);
    expect(experimentRows[1][experimentRows[0].indexOf("title")]).toBe("Sleep and bench");
    expect(experimentRows[1][experimentRows[0].indexOf("is_current_version")]).toBe("true");

    const consentRows = parseCsv(buildCsv(bundle, "consents"));
    expect(consentRows[1][consentRows[0].indexOf("purpose")]).toBe("optional_context");

    // Spreadsheet formula injection is neutralized for string cells only.
    expect(csvEscape("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(csvEscape("@cmd")).toBe("'@cmd");
    expect(csvEscape("-2+3")).toBe("'-2+3");
    expect(csvEscape(5)).toBe("5");
    expect(csvEscape('a,b "quoted"')).toBe('"a,b ""quoted"""');
    expect(exportFilename("json", null, exportedAt.toISOString())).toBe(
      "replab-export-2026-12-18.json",
    );
    expect(exportFilename("csv", "check-ins", exportedAt.toISOString())).toBe(
      "replab-check-ins-2026-12-18.csv",
    );
  });

  it("records consent decisions in history and deletes only the owner's check-ins", async () => {
    const aliceWorkoutId = await createCompletedWorkout(handle, alice);
    const bobWorkoutId = await createCompletedWorkout(handle, bob);

    let status = await getOptionalContextConsent(handle.db, alice.id);
    expect(status.active).toBe(true);
    expect(status.history).toHaveLength(1);

    // Extra grant while active is a no-op on history.
    await grantOptionalContextConsent(handle.db, alice.id);
    status = await getOptionalContextConsent(handle.db, alice.id);
    expect(status.history).toHaveLength(1);

    expect(await withdrawOptionalContextConsent(handle.db, alice.id)).toBe(1);
    expect(await withdrawOptionalContextConsent(handle.db, alice.id)).toBe(0);
    status = await getOptionalContextConsent(handle.db, alice.id);
    expect(status.active).toBe(false);
    expect(status.history[0].withdrawnAt).not.toBeNull();

    // Saving context again records a new explicit grant instead of reviving the old row.
    const savedAgain = await upsertWorkoutCheckIn(handle.db, alice.id, aliceWorkoutId, {
      sleepHours: 6.5,
      energy: 3,
    });
    expect(savedAgain.ok).toBe(true);
    status = await getOptionalContextConsent(handle.db, alice.id);
    expect(status.active).toBe(true);
    expect(status.history).toHaveLength(2);
    expect(status.history.filter((entry) => entry.withdrawnAt === null)).toHaveLength(1);

    const overview = await getPrivacyOverview(handle.db, alice.id);
    expect(overview).toMatchObject({
      checkInCount: 1,
      workoutCount: 1,
      experimentCount: 0,
      optionalContext: { active: true },
    });

    expect(await deleteAllCheckIns(handle.db, alice.id)).toBe(1);
    expect(await deleteAllCheckIns(handle.db, alice.id)).toBe(0);
    expect(
      await handle.db
        .select()
        .from(checkIns)
        .where(eq(checkIns.userId, alice.id)),
    ).toHaveLength(0);
    // Workouts and Bob's check-in are untouched.
    expect(
      await handle.db.select().from(workouts).where(eq(workouts.id, aliceWorkoutId)),
    ).toHaveLength(1);
    const bobCheckIns = await handle.db
      .select()
      .from(checkIns)
      .where(and(eq(checkIns.userId, bob.id), eq(checkIns.workoutId, bobWorkoutId)));
    expect(bobCheckIns).toHaveLength(1);
    expect(
      await handle.db
        .select()
        .from(consents)
        .where(eq(consents.userId, bob.id)),
    ).toHaveLength(1);
  });

  it("deletes an account with cascade across all owned data and leaves other users intact", async () => {
    const aliceRoutineId = await createRoutine(handle.db, alice.id, routinePlan());
    const aliceWorkoutId = await createCompletedWorkout(handle, alice);
    const aliceExperimentId = await seedExperiment(handle, alice.id, aliceWorkoutId);

    const now = new Date();
    await handle.db.insert(accounts).values({
      id: randomUUID(),
      accountId: alice.email,
      providerId: "credential",
      userId: alice.id,
      password: "not-a-real-hash",
      createdAt: now,
      updatedAt: now,
    });
    await handle.db.insert(sessions).values({
      id: randomUUID(),
      token: randomUUID(),
      userId: alice.id,
      expiresAt: new Date(now.getTime() + 86_400_000),
      createdAt: now,
      updatedAt: now,
    });

    const bobRoutineId = await createRoutine(handle.db, bob.id, routinePlan());
    const bobWorkoutId = await createCompletedWorkout(handle, bob);
    const bobExperimentId = await seedExperiment(handle, bob.id, bobWorkoutId);

    const aliceRoutineExerciseIds = (
      await handle.db
        .select({ id: routineExercises.id })
        .from(routineExercises)
        .where(eq(routineExercises.routineId, aliceRoutineId))
    ).map((row) => row.id);
    const aliceWorkoutExerciseIds = (
      await handle.db
        .select({ id: workoutExercises.id })
        .from(workoutExercises)
        .where(eq(workoutExercises.workoutId, aliceWorkoutId))
    ).map((row) => row.id);
    expect(aliceRoutineExerciseIds.length).toBeGreaterThan(0);
    expect(aliceWorkoutExerciseIds.length).toBeGreaterThan(0);

    expect(await deleteAccount(handle.db, alice.id)).toBe(true);
    expect(await deleteAccount(handle.db, alice.id)).toBe(false);

    expect(await handle.db.select().from(users).where(eq(users.id, alice.id))).toHaveLength(0);
    expect(await handle.db.select().from(sessions).where(eq(sessions.userId, alice.id))).toHaveLength(0);
    expect(await handle.db.select().from(accounts).where(eq(accounts.userId, alice.id))).toHaveLength(0);
    expect(await handle.db.select().from(routines).where(eq(routines.id, aliceRoutineId))).toHaveLength(0);
    expect(
      await handle.db
        .select()
        .from(routineExercises)
        .where(eq(routineExercises.routineId, aliceRoutineId)),
    ).toHaveLength(0);
    expect(
      await handle.db
        .select()
        .from(routineSets)
        .where(inArray(routineSets.routineExerciseId, aliceRoutineExerciseIds)),
    ).toHaveLength(0);
    expect(await handle.db.select().from(workouts).where(eq(workouts.userId, alice.id))).toHaveLength(0);
    expect(
      await handle.db
        .select()
        .from(workoutExercises)
        .where(eq(workoutExercises.workoutId, aliceWorkoutId)),
    ).toHaveLength(0);
    expect(
      await handle.db
        .select()
        .from(workoutSets)
        .where(inArray(workoutSets.workoutExerciseId, aliceWorkoutExerciseIds)),
    ).toHaveLength(0);
    expect(await handle.db.select().from(checkIns).where(eq(checkIns.userId, alice.id))).toHaveLength(0);
    expect(
      await handle.db.select().from(experiments).where(eq(experiments.id, aliceExperimentId)),
    ).toHaveLength(0);
    expect(
      await handle.db
        .select()
        .from(experimentVersions)
        .where(eq(experimentVersions.experimentId, aliceExperimentId)),
    ).toHaveLength(0);
    expect(
      await handle.db
        .select()
        .from(experimentObservations)
        .where(eq(experimentObservations.experimentId, aliceExperimentId)),
    ).toHaveLength(0);
    expect(await handle.db.select().from(consents).where(eq(consents.userId, alice.id))).toHaveLength(0);

    // Bob's full workspace remains intact.
    expect(await handle.db.select().from(users).where(eq(users.id, bob.id))).toHaveLength(1);
    expect(await handle.db.select().from(routines).where(eq(routines.id, bobRoutineId))).toHaveLength(1);
    expect(await handle.db.select().from(workouts).where(eq(workouts.id, bobWorkoutId))).toHaveLength(1);
    expect(await handle.db.select().from(checkIns).where(eq(checkIns.userId, bob.id))).toHaveLength(1);
    expect(
      await handle.db.select().from(experiments).where(eq(experiments.id, bobExperimentId)),
    ).toHaveLength(1);
    expect(
      await handle.db.select().from(experimentObservations).where(eq(experimentObservations.experimentId, bobExperimentId)),
    ).toHaveLength(1);
    expect(await loadExportBundle(handle.db, alice.id)).toBeNull();
    expect(await loadExportBundle(handle.db, bob.id)).not.toBeNull();
  });
});
