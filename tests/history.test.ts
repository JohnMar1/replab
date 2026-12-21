import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import type { DbHandle } from "@/lib/db";
import { checkIns, workoutExercises, workoutSets } from "@/lib/db/schema";
import { upsertWorkoutCheckIn } from "@/lib/context/check-ins";
import { buildContextExplorer } from "@/lib/analytics/context";
import {
  buildExerciseProgress,
  computePersonalRecords,
  exerciseComparableKey,
  summarizeSession,
} from "@/lib/analytics/engine";
import { loadAnalyticsWorkouts } from "@/lib/analytics/repository";
import {
  abandonWorkout,
  deleteWorkout,
  editCompletedWorkout,
  finishWorkout,
  getWorkoutDetail,
  startWorkout,
  syncWorkout,
  type WorkoutDetail,
  type WorkoutMutationResult,
} from "@/lib/workouts/service";
import { filterHistoryWorkouts, sessionsByLocalDate } from "@/lib/workouts/history";
import { createTestDb, createTestUser } from "./helpers/db";

function setInput(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    setType: "normal" as const,
    ...overrides,
  };
}

function exerciseInput(
  exerciseId: string,
  sets: Record<string, unknown>[] = [setInput()],
  overrides: Record<string, unknown> = {},
) {
  return {
    id: randomUUID(),
    exerciseId,
    sets,
    ...overrides,
  };
}

function payload(
  version: number,
  mutationId = randomUUID(),
  exercises: Record<string, unknown>[] = [],
  title = "Session",
) {
  return { version, mutationId, title, exercises };
}

function expectOk(result: WorkoutMutationResult): WorkoutDetail {
  if (!result.ok) throw new Error(`Expected ok result, got ${result.code}: ${result.error}`);
  return result.workout;
}

async function startEmpty(handle: DbHandle, user: { id: string; timezone: string }) {
  const result = await startWorkout(handle.db, user);
  if (!result.ok) throw new Error(result.error);
  return result.workoutId;
}

function completedEditSets(workout: WorkoutDetail) {
  return workout.exercises.flatMap((exercise) =>
    exercise.sets.map((set) => ({
      id: set.id,
      setType: set.setType,
      targetRepsMin: set.targetRepsMin,
      targetRepsMax: set.targetRepsMax,
      targetLoadKg: set.targetLoadKg,
      targetRpe: set.targetRpe,
      targetDurationSeconds: set.targetDurationSeconds,
      targetDistanceM: set.targetDistanceM,
      actualLoadKg: set.actualLoadKg,
      actualReps: set.actualReps,
      actualRpe: set.actualRpe,
      durationSeconds: set.durationSeconds,
      distanceM: set.distanceM,
      completedAt: set.completedAt,
      note: set.note,
    })),
  );
}

describe("history, editing and deleting completed workouts", () => {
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

  it("edits completed workouts with optimistic version, idempotency, validation and isolation", async () => {
    const workoutId = await startEmpty(handle, alice);
    const working = setInput({
      actualLoadKg: 80,
      actualReps: 5,
      actualRpe: 8,
      completedAt: "2026-12-10T18:10:00.000Z",
      note: "solid",
    });
    const warmup = setInput({
      setType: "warmup",
      actualLoadKg: 40,
      actualReps: 10,
      completedAt: "2026-12-10T18:00:00.000Z",
    });
    const failure = setInput({
      setType: "failure",
      actualLoadKg: 85,
      actualReps: 2,
      completedAt: "2026-12-10T18:20:00.000Z",
    });
    const incomplete = setInput({ actualLoadKg: 80, actualReps: 4 });
    const bench = exerciseInput("bench", [warmup, working, failure, incomplete], {
      restSeconds: 120,
      notes: "  paused  ",
    });

    expectOk(await syncWorkout(handle.db, alice.id, workoutId, payload(1, randomUUID(), [bench], "Push A")));
    const finished = expectOk(await finishWorkout(handle.db, alice.id, workoutId, 2));
    expect(finished.status).toBe("completed");
    expect(finished.version).toBe(3);
    expect(finished.exercises[0].snapshot).toEqual({
      name: "Barbell bench press",
      equipment: "Barbell",
      metric: "load",
      convention: "total",
    });

    // The active-only sync endpoint still rejects completed workouts.
    const staleSync = await syncWorkout(handle.db, alice.id, workoutId, payload(3));
    expect(staleSync.ok).toBe(false);
    if (!staleSync.ok) expect(staleSync.code).toBe("not_active");

    const editExercise = finished.exercises[0];
    const editSets = completedEditSets(finished).map((set) =>
      set.id === working.id
        ? { ...set, actualLoadKg: 90, actualReps: 3, actualRpe: 9, note: "corrected" }
        : set,
    );
    const editMutationId = randomUUID();
    const editPayload = payload(
      finished.version,
      editMutationId,
      [
        {
          id: editExercise.id,
          exerciseId: editExercise.exerciseId,
          restSeconds: editExercise.restSeconds,
          notes: " edited note ",
          sets: editSets,
        },
      ],
      "  Push A edited  ",
    );

    const bobEdit = await editCompletedWorkout(handle.db, bob.id, workoutId, editPayload);
    expect(bobEdit.ok).toBe(false);
    if (!bobEdit.ok) expect(bobEdit.code).toBe("not_found");

    const edited = expectOk(await editCompletedWorkout(handle.db, alice.id, workoutId, editPayload));
    expect(edited.title).toBe("Push A edited");
    expect(edited.version).toBe(4);
    expect(edited.status).toBe("completed");
    expect(edited.endAt).toBe(finished.endAt);
    expect(edited.exercises[0].id).toBe(editExercise.id);
    expect(edited.exercises[0].notes).toBe("edited note");
    expect(edited.exercises[0].snapshot).toEqual(finished.exercises[0].snapshot);
    expect(edited.exercises[0].sets).toHaveLength(4);
    const editedWorking = edited.exercises[0].sets.find((set) => set.id === working.id)!;
    expect(editedWorking.actualLoadKg).toBe(90);
    expect(editedWorking.actualReps).toBe(3);
    expect(editedWorking.actualRpe).toBe(9);
    expect(editedWorking.completedAt).toBe("2026-12-10T18:10:00.000Z");

    // Retrying the exact same mutation is idempotent.
    const retry = expectOk(await editCompletedWorkout(handle.db, alice.id, workoutId, editPayload));
    expect(retry.version).toBe(4);
    expect(retry.title).toBe("Push A edited");

    // Stale edits never overwrite silently and return the latest workout.
    const staleEdit = await editCompletedWorkout(
      handle.db,
      alice.id,
      workoutId,
      payload(3, randomUUID(), editPayload.exercises, "Stale edit"),
    );
    expect(staleEdit.ok).toBe(false);
    if (!staleEdit.ok && staleEdit.code === "conflict") {
      expect(staleEdit.workout.version).toBe(4);
      expect(staleEdit.workout.title).toBe("Push A edited");
    } else {
      throw new Error("Expected conflict result");
    }

    // Completed sets must still satisfy metric validation when editing.
    const invalidSets = editSets.map((set) =>
      set.id === working.id ? { ...set, actualReps: null } : set,
    );
    const invalidEdit = await editCompletedWorkout(
      handle.db,
      alice.id,
      workoutId,
      payload(4, randomUUID(), [{ ...editPayload.exercises[0], sets: invalidSets }], "Bad set"),
    );
    expect(invalidEdit.ok).toBe(false);
    if (!invalidEdit.ok) {
      expect(invalidEdit.code).toBe("validation");
      expect(invalidEdit.error).toContain("Enter load and reps");
    }

    // Active and abandoned workouts cannot use the completed-edit path.
    const activeId = await startEmpty(handle, alice);
    const activeEdit = await editCompletedWorkout(handle.db, alice.id, activeId, payload(1));
    expect(activeEdit.ok).toBe(false);
    if (!activeEdit.ok) expect(activeEdit.error).toContain("Finish the active workout");
    const activeDetail = await getWorkoutDetail(handle.db, alice.id, activeId);
    const abandoned = expectOk(await abandonWorkout(handle.db, alice.id, activeId, activeDetail!.version));
    const abandonedEdit = await editCompletedWorkout(
      handle.db,
      alice.id,
      activeId,
      payload(abandoned.version),
    );
    expect(abandonedEdit.ok).toBe(false);
    if (!abandonedEdit.ok) expect(abandonedEdit.error).toContain("Abandoned workouts cannot be edited");
  });

  it("loads normalized analytics from the database with context, one observation per workout and user isolation", async () => {
    const workoutId = await startEmpty(handle, alice);
    const firstEntry = exerciseInput("bench", [
      setInput({
        setType: "warmup",
        actualLoadKg: 40,
        actualReps: 10,
        completedAt: "2026-12-11T18:00:00.000Z",
      }),
      setInput({
        actualLoadKg: 80,
        actualReps: 5,
        completedAt: "2026-12-11T18:05:00.000Z",
      }),
    ]);
    const secondEntry = exerciseInput("bench", [
      setInput({
        actualLoadKg: 85,
        actualReps: 3,
        completedAt: "2026-12-11T18:20:00.000Z",
      }),
    ]);
    expectOk(
      await syncWorkout(
        handle.db,
        alice.id,
        workoutId,
        payload(1, randomUUID(), [firstEntry, secondEntry], "Push A"),
      ),
    );
    const checkIn = await upsertWorkoutCheckIn(handle.db, alice.id, workoutId, {
      sleepHours: 7.5,
      energy: 4,
      caffeineUsed: true,
      stress: 2,
      soreness: 1,
    });
    expect(checkIn.ok).toBe(true);
    expectOk(await finishWorkout(handle.db, alice.id, workoutId, 2));

    // Another abandoned session and an active draft must stay out of analytics.
    const abandonedId = await startEmpty(handle, alice);
    expectOk(await abandonWorkout(handle.db, alice.id, abandonedId, 1));
    const activeId = await startEmpty(handle, alice);
    expect(activeId).toBeTruthy();

    // Bob's completed workout must never leak into Alice's analytics.
    const bobId = await startEmpty(handle, bob);
    expectOk(
      await syncWorkout(
        handle.db,
        bob.id,
        bobId,
        payload(
          1,
          randomUUID(),
          [
            exerciseInput("bench", [
              setInput({
                actualLoadKg: 200,
                actualReps: 5,
                completedAt: "2026-12-11T19:00:00.000Z",
              }),
            ]),
          ],
          "Bob session",
        ),
      ),
    );
    expectOk(await finishWorkout(handle.db, bob.id, bobId, 2));

    const aliceCompleted = await loadAnalyticsWorkouts(handle.db, alice.id);
    expect(aliceCompleted).toHaveLength(1);
    expect(aliceCompleted[0]).toMatchObject({
      id: workoutId,
      title: "Push A",
      status: "completed",
      source: "real",
    });
    expect(aliceCompleted[0].context).toMatchObject({
      sleepHours: 7.5,
      energy: 4,
      caffeineUsed: true,
      stress: 2,
      soreness: 1,
      sleepQuality: null,
      mealStatus: null,
    });
    expect(aliceCompleted[0].exercises).toHaveLength(2);
    expect(aliceCompleted[0].exercises[0].sets).toHaveLength(2);
    expect(aliceCompleted[0].exercises[0].primaryMuscles).toEqual(["Chest"]);
    expect(aliceCompleted[0].exercises[0].secondaryMuscles).toContain("Triceps");

    const withAbandoned = await loadAnalyticsWorkouts(handle.db, alice.id, { includeAbandoned: true });
    expect(withAbandoned.map((workout) => workout.status).sort()).toEqual(["abandoned", "completed"]);

    const summary = summarizeSession(aliceCompleted[0]);
    expect(summary.workingSets).toBe(2);
    expect(summary.warmupSets).toBe(1);
    expect(summary.volumeKg).toBe(80 * 5 + 85 * 3);

    const snapshot = aliceCompleted[0].exercises[0].snapshot;
    const key = exerciseComparableKey(aliceCompleted[0].exercises[0]);
    const progress = buildExerciseProgress(aliceCompleted, key)!;
    expect(progress.points).toHaveLength(1);
    expect(progress.points[0].workingSetCount).toBe(2);
    expect(progress.points[0].e1rm).toBeCloseTo(85 * (1 + 3 / 30), 6);
    expect(progress.points[0].volumeKg).toBe(80 * 5 + 85 * 3);

    const records = computePersonalRecords(aliceCompleted);
    expect(records).toHaveLength(1);
    expect(records[0].sessionCount).toBe(1);
    expect(records[0].workingSetCount).toBe(2);
    expect(records[0].excludedSetCounts.warmup).toBe(1);
    expect(records[0].bestSet?.set.actualLoadKg).toBe(85);
    expect(records[0].snapshot).toEqual(snapshot);

    // Duplicate bench entries in one workout collapse to one context observation.
    const explorer = buildContextExplorer(aliceCompleted, { exerciseKey: key, factorId: "caffeine" });
    expect(explorer.eligibleObservations).toBe(1);
    expect(explorer.rows).toHaveLength(1);
    expect(explorer.rows[0]).toMatchObject({
      workoutId,
      value: explorer.rows[0].value,
      group: 0,
      groupLabel: "Caffeine used",
      source: "real",
    });
    expect(explorer.rows[0].context?.sleepHours).toBe(7.5);
    expect(explorer.groups.map((group) => group.n)).toEqual([1, 0]);
    expect(explorer.status).toBe("Insufficient observations");
    expect(explorer.difference).toBeNull();

    // History filtering helper works on normalized repository rows.
    const filtered = filterHistoryWorkouts(withAbandoned, {
      query: "push",
      status: "completed",
      month: "2026-12",
    });
    expect(filtered.map((workout) => workout.id)).toEqual([workoutId]);
    const grouped = sessionsByLocalDate(withAbandoned);
    expect([...grouped.values()].flat()).toHaveLength(2);
  });

  it("deletes owned workouts and attached check-ins without touching other accounts", async () => {
    const workoutId = await startEmpty(handle, alice);
    expectOk(
      await syncWorkout(
        handle.db,
        alice.id,
        workoutId,
        payload(
          1,
          randomUUID(),
          [
            exerciseInput("bench", [
              setInput({
                actualLoadKg: 80,
                actualReps: 5,
                completedAt: "2026-12-12T18:00:00.000Z",
              }),
            ]),
          ],
          "Delete me",
        ),
      ),
    );
    const checkIn = await upsertWorkoutCheckIn(handle.db, alice.id, workoutId, { sleepHours: 7 });
    expect(checkIn.ok).toBe(true);
    expectOk(await finishWorkout(handle.db, alice.id, workoutId, 2));

    const bobWorkoutId = await startEmpty(handle, bob);
    expectOk(await finishWorkout(handle.db, bob.id, bobWorkoutId, 1));
    const bobCheckIn = await upsertWorkoutCheckIn(handle.db, bob.id, bobWorkoutId, { energy: 3 });
    expect(bobCheckIn.ok).toBe(true);

    const exercisesBefore = await handle.db
      .select({ id: workoutExercises.id })
      .from(workoutExercises)
      .where(eq(workoutExercises.workoutId, workoutId));
    expect(exercisesBefore).toHaveLength(1);
    const setsBefore = await handle.db
      .select({ id: workoutSets.id })
      .from(workoutSets)
      .where(
        inArray(
          workoutSets.workoutExerciseId,
          exercisesBefore.map((row) => row.id),
        ),
      );
    expect(setsBefore).toHaveLength(1);

    // Another user cannot delete Alice's workout, and invalid ids are rejected.
    expect(await deleteWorkout(handle.db, bob.id, workoutId)).toBe(false);
    expect(await deleteWorkout(handle.db, alice.id, "not-a-uuid")).toBe(false);
    expect(await getWorkoutDetail(handle.db, alice.id, workoutId)).not.toBeNull();

    expect(await deleteWorkout(handle.db, alice.id, workoutId)).toBe(true);
    expect(await deleteWorkout(handle.db, alice.id, workoutId)).toBe(false);
    expect(await getWorkoutDetail(handle.db, alice.id, workoutId)).toBeNull();
    expect(await getWorkoutDetail(handle.db, bob.id, bobWorkoutId)).not.toBeNull();

    expect(
      await handle.db.select().from(workoutExercises).where(eq(workoutExercises.workoutId, workoutId)),
    ).toHaveLength(0);
    expect(
      await handle.db
        .select()
        .from(workoutSets)
        .where(
          inArray(
            workoutSets.workoutExerciseId,
            exercisesBefore.map((row) => row.id),
          ),
        ),
    ).toHaveLength(0);
    expect(await handle.db.select().from(checkIns).where(eq(checkIns.workoutId, workoutId))).toHaveLength(0);
    // Bob's workout and check-in are untouched.
    expect(await handle.db.select().from(checkIns).where(eq(checkIns.workoutId, bobWorkoutId))).toHaveLength(1);
  });
});
