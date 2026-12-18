import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { DbHandle } from "@/lib/db";
import { workoutExercises, workouts, workoutSets } from "@/lib/db/schema";
import { createCustomExercise, archiveCustomExercise } from "@/lib/exercises/repository";
import { isSameOrigin } from "@/lib/http";
import { createRoutine, setRoutineArchived, updateRoutine, type RoutineWriteInput } from "@/lib/routines/service";
import { getSetCompletionIssue } from "@/lib/workouts/validation";
import {
  abandonWorkout,
  finishWorkout,
  getWorkoutDetail,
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

function expectOk(result: WorkoutMutationResult) {
  if (!result.ok) {
    throw new Error(`Expected ok result, got ${result.code}: ${result.error}`);
  }
  return result.workout;
}

function routinePlan(exerciseId: string, sets = 3): RoutineWriteInput["exercises"][number] {
  return {
    exerciseId,
    restSeconds: 120,
    targets: Array.from({ length: sets }, () => ({
      setType: "normal" as const,
      targetRepsMin: 5,
      targetRepsMax: 8,
      targetLoadKg: 80,
      targetRpe: 8,
      targetDurationSeconds: null,
      targetDistanceM: null,
    })),
  };
}

describe("workout logging service", () => {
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

  it("starts from a routine snapshot and resumes instead of duplicating an active workout", async () => {
    const routineId = await createRoutine(handle.db, alice.id, {
      title: "Push day",
      description: null,
      folder: null,
      exercises: [routinePlan("bench", 3)],
    });

    const started = await startWorkout(handle.db, alice, { routineId });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.resumed).toBe(false);

    const workout = await getWorkoutDetail(handle.db, alice.id, started.workoutId);
    expect(workout).not.toBeNull();
    expect(workout?.title).toBe("Push day");
    expect(workout?.status).toBe("active");
    expect(workout?.version).toBe(1);
    expect(workout?.planSnapshot?.sourceRoutineId).toBe(routineId);
    expect(workout?.planSnapshot?.exercises).toHaveLength(1);
    expect(workout?.planSnapshot?.exercises[0].restSeconds).toBe(120);
    expect(workout?.planSnapshot?.exercises[0].sets).toHaveLength(3);
    expect(workout?.planSnapshot?.exercises[0].sets[0]).toMatchObject({
      targetRepsMin: 5,
      targetRepsMax: 8,
      targetLoadKg: 80,
      targetRpe: 8,
    });
    expect(workout?.exercises).toHaveLength(1);
    expect(workout?.exercises[0].exerciseId).toBe("bench");
    expect(workout?.exercises[0].restSeconds).toBe(120);
    expect(workout?.exercises[0].sets).toHaveLength(3);
    expect(workout?.exercises[0].sets[0].completedAt).toBeNull();
    expect(workout?.exercises[0].sets[0].actualLoadKg).toBeNull();

    // Starting again from another routine resumes the existing draft.
    const routineTwo = await createRoutine(handle.db, alice.id, {
      title: "Pull day",
      description: null,
      folder: null,
      exercises: [routinePlan("row", 2)],
    });
    const resumed = await startWorkout(handle.db, alice, { routineId: routineTwo });
    expect(resumed).toEqual({ ok: true, workoutId: started.workoutId, resumed: true });

    const activeRows = await handle.db
      .select({ id: workouts.id })
      .from(workouts)
      .where(and(eq(workouts.userId, alice.id), eq(workouts.status, "active")));
    expect(activeRows).toHaveLength(1);
  });

  it("starts an empty session, validates routine ownership/archival, and isolates users", async () => {
    const empty = await startWorkout(handle.db, alice);
    expect(empty.ok).toBe(true);
    if (!empty.ok) return;
    const detail = await getWorkoutDetail(handle.db, alice.id, empty.workoutId);
    expect(detail?.title).toBe("Open session");
    expect(detail?.exercises).toEqual([]);
    expect(detail?.planSnapshot).toMatchObject({ sourceRoutineId: null, exercises: [] });
    expect(detail?.timezone).toBe(alice.timezone);

    const missingRoutine = await startWorkout(handle.db, bob, { routineId: randomUUID() });
    expect(missingRoutine.ok).toBe(false);
    if (!missingRoutine.ok) expect(missingRoutine.code).toBe("not_found");

    // Bob cannot start from Alice's routine.
    const aliceRoutine = await createRoutine(handle.db, alice.id, {
      title: "Alice plan",
      description: null,
      folder: null,
      exercises: [routinePlan("squat", 2)],
    });
    const bobStart = await startWorkout(handle.db, bob, { routineId: aliceRoutine });
    expect(bobStart.ok).toBe(false);
    if (!bobStart.ok) expect(bobStart.code).toBe("not_found");

    // Bob can start his own active workout independently of Alice's.
    const bobEmpty = await startWorkout(handle.db, bob, { title: "  Bob open  " });
    expect(bobEmpty.ok).toBe(true);
    if (!bobEmpty.ok) return;
    expect(bobEmpty.resumed).toBe(false);
    expect((await getWorkoutDetail(handle.db, bob.id, bobEmpty.workoutId))?.title).toBe("Bob open");

    // Archived routines cannot be started.
    await setRoutineArchived(handle.db, alice.id, aliceRoutine, true);
    await abandonWorkout(handle.db, alice.id, empty.workoutId, 1);
    const archivedStart = await startWorkout(handle.db, alice, { routineId: aliceRoutine });
    expect(archivedStart.ok).toBe(false);
    if (!archivedStart.ok) expect(archivedStart.code).toBe("validation");

    // Ownership checks on reads/mutations return not_found.
    expect(await getWorkoutDetail(handle.db, bob.id, empty.workoutId)).toBeNull();
    expect(await getWorkoutDetail(handle.db, alice.id, "not-a-uuid")).toBeNull();
    const bobSync = await syncWorkout(handle.db, bob.id, empty.workoutId, payload(1));
    expect(bobSync.ok).toBe(false);
    if (!bobSync.ok) expect(bobSync.code).toBe("not_found");
    const bobFinish = await finishWorkout(handle.db, bob.id, empty.workoutId, 1);
    expect(bobFinish.ok).toBe(false);
    if (!bobFinish.ok) expect(bobFinish.code).toBe("not_found");
  });

  it("keeps plan snapshots immutable when the routine changes after starting", async () => {
    const routineId = await createRoutine(handle.db, alice.id, {
      title: "Leg day",
      description: null,
      folder: null,
      exercises: [routinePlan("squat", 3)],
    });
    const started = await startWorkout(handle.db, alice, { routineId });
    if (!started.ok) throw new Error(started.error);

    await updateRoutine(handle.db, alice.id, routineId, {
      title: "Leg day v2",
      description: null,
      folder: null,
      exercises: [routinePlan("squat", 5)],
    });

    const workout = await getWorkoutDetail(handle.db, alice.id, started.workoutId);
    expect(workout?.title).toBe("Leg day");
    expect(workout?.planSnapshot?.routineTitle).toBe("Leg day");
    expect(workout?.exercises).toHaveLength(1);
    expect(workout?.exercises[0].sets).toHaveLength(3);
  });

  it("syncs full draft state, snapshots exercise facts, and distinguishes unknown from zero", async () => {
    const started = await startWorkout(handle.db, alice);
    if (!started.ok) throw new Error(started.error);
    const workoutId = started.workoutId;

    const completedAt = new Date().toISOString();
    const bench = exerciseInput(
      "bench",
      [
        setInput({ actualLoadKg: 80.5, actualReps: 5, actualRpe: 8, completedAt, note: "  felt strong  " }),
        setInput({ actualReps: 0 }),
        setInput({}),
      ],
      { restSeconds: 90, notes: "  arch back  " },
    );

    const first = await syncWorkout(handle.db, alice.id, workoutId, payload(1, randomUUID(), [bench], "  Push A  "));
    const saved = expectOk(first);
    expect(saved.version).toBe(2);
    expect(saved.title).toBe("Push A");
    expect(saved.exercises).toHaveLength(1);
    expect(saved.exercises[0].restSeconds).toBe(90);
    expect(saved.exercises[0].notes).toBe("arch back");
    expect(saved.exercises[0].snapshot).toMatchObject({ metric: "load" });
    expect(saved.exercises[0].snapshot.name.length).toBeGreaterThan(0);
    expect(saved.exercises[0].sets[0]).toMatchObject({
      actualLoadKg: 80.5,
      actualReps: 5,
      actualRpe: 8,
      note: "felt strong",
      completedAt,
    });
    // Explicit zero stays zero, omitted/blank stays unknown (null).
    expect(saved.exercises[0].sets[1].actualReps).toBe(0);
    expect(saved.exercises[0].sets[1].actualLoadKg).toBeNull();
    expect(saved.exercises[0].sets[2].actualReps).toBeNull();
    expect(saved.exercises[0].sets[2].actualLoadKg).toBeNull();

    // Full-state replacement removes dropped exercises/sets; snapshots persist.
    const squat = exerciseInput("squat", [setInput({ actualLoadKg: 100, actualReps: 3 })]);
    bench.sets = [setInput({ actualLoadKg: 82.5, actualReps: 6, completedAt: new Date().toISOString() })];
    const second = await syncWorkout(
      handle.db,
      alice.id,
      workoutId,
      payload(2, randomUUID(), [squat, bench], "Push A"),
    );
    const replaced = expectOk(second);
    expect(replaced.version).toBe(3);
    expect(replaced.exercises.map((exercise) => exercise.exerciseId)).toEqual(["squat", "bench"]);
    expect(replaced.exercises[1].sets).toHaveLength(1);
    expect(replaced.exercises[1].sets[0].actualLoadKg).toBe(82.5);

    const rows = await handle.db.select().from(workouts).where(eq(workouts.id, workoutId));
    expect(rows).toHaveLength(1);
    const exerciseRows = await handle.db
      .select()
      .from(workoutExercises)
      .where(eq(workoutExercises.workoutId, workoutId));
    expect(exerciseRows).toHaveLength(2);
    const setRows = await handle.db.select().from(workoutSets);
    expect(setRows).toHaveLength(2);
  });

  it("rejects invalid completed sets but allows incomplete drafts, and validates metrics", async () => {
    const started = await startWorkout(handle.db, alice);
    if (!started.ok) throw new Error(started.error);

    const missingReps = await syncWorkout(
      handle.db,
      alice.id,
      started.workoutId,
      payload(1, randomUUID(), [
        exerciseInput("bench", [setInput({ actualLoadKg: 100, completedAt: new Date().toISOString() })]),
      ]),
    );
    expect(missingReps.ok).toBe(false);
    if (!missingReps.ok) {
      expect(missingReps.code).toBe("validation");
      expect(missingReps.error).toContain("Enter load and reps");
    }

    // The same set left incomplete saves as a draft.
    const draftOnly = await syncWorkout(
      handle.db,
      alice.id,
      started.workoutId,
      payload(1, randomUUID(), [exerciseInput("bench", [setInput({ actualLoadKg: 100 })])]),
    );
    expect(expectOk(draftOnly).exercises[0].sets[0].completedAt).toBeNull();

    // Validation errors: unknown exercise, archived exercise, another user's custom exercise.
    const unknown = await syncWorkout(
      handle.db,
      alice.id,
      started.workoutId,
      payload(2, randomUUID(), [exerciseInput("does-not-exist")]),
    );
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.code).toBe("validation");

    const aliceCustom = await createCustomExercise(handle.db, alice.id, {
      name: "Alpine press",
      metric: "load",
      convention: "per_side",
      equipment: "Kettlebell",
      primaryMuscles: ["Shoulders"],
      instructions: null,
    });
    const bobCustom = await createCustomExercise(handle.db, bob.id, {
      name: "Bob curl",
      metric: "reps",
      convention: null,
      equipment: "Bodyweight",
      primaryMuscles: ["Biceps"],
      instructions: null,
    });

    const bobExercise = await syncWorkout(
      handle.db,
      alice.id,
      started.workoutId,
      payload(2, randomUUID(), [exerciseInput(bobCustom.id)]),
    );
    expect(bobExercise.ok).toBe(false);
    if (!bobExercise.ok) expect(bobExercise.code).toBe("validation");

    // Added custom exercise snapshots its facts; after archiving it stays editable.
    const added = await syncWorkout(
      handle.db,
      alice.id,
      started.workoutId,
      payload(2, randomUUID(), [exerciseInput(aliceCustom.id, [setInput({ actualLoadKg: 20, actualReps: 6 })])]),
    );
    const addedWorkout = expectOk(added);
    expect(addedWorkout.exercises[0].snapshot).toEqual({
      name: "Alpine press",
      equipment: "Kettlebell",
      metric: "load",
      convention: "per_side",
    });

    expect(await archiveCustomExercise(handle.db, alice.id, aliceCustom.id)).toBe(true);
    // Existing exercise snapshot is preserved and remains editable even when archived...
    const existingExerciseId = addedWorkout.exercises[0].id;
    const edited = await syncWorkout(
      handle.db,
      alice.id,
      started.workoutId,
      payload(3, randomUUID(), [
        {
          id: existingExerciseId,
          exerciseId: aliceCustom.id,
          restSeconds: 60,
          notes: "kept",
          sets: [setInput({ actualLoadKg: 22.5, actualReps: 6, completedAt: new Date().toISOString() })],
        },
      ]),
    );
    expect(expectOk(edited).exercises[0].snapshot.name).toBe("Alpine press");
    // ...but adding the archived exercise as a new entry is rejected.
    const archivedAdd = await syncWorkout(
      handle.db,
      alice.id,
      started.workoutId,
      payload(4, randomUUID(), [exerciseInput(aliceCustom.id)]),
    );
    expect(archivedAdd.ok).toBe(false);
    if (!archivedAdd.ok) expect(archivedAdd.code).toBe("validation");

    // Metric rules via the shared pure helper.
    expect(getSetCompletionIssue("load", { actualLoadKg: 50, actualReps: 5, actualRpe: 8, durationSeconds: null, distanceM: null })).toBeNull();
    expect(getSetCompletionIssue("load", { actualLoadKg: 50, actualReps: 0, actualRpe: null, durationSeconds: null, distanceM: null })).not.toBeNull();
    expect(getSetCompletionIssue("load", { actualLoadKg: 50, actualReps: 5, actualRpe: 11, durationSeconds: null, distanceM: null })).not.toBeNull();
    expect(getSetCompletionIssue("load", { actualLoadKg: 50, actualReps: 5, actualRpe: 0, durationSeconds: null, distanceM: null })).not.toBeNull();
    expect(getSetCompletionIssue("reps", { actualLoadKg: null, actualReps: 12, actualRpe: 7, durationSeconds: null, distanceM: null })).toBeNull();
    expect(getSetCompletionIssue("reps", { actualLoadKg: null, actualReps: 0, actualRpe: null, durationSeconds: null, distanceM: null })).not.toBeNull();
    expect(getSetCompletionIssue("weighted_bodyweight", { actualLoadKg: 0, actualReps: 8, actualRpe: null, durationSeconds: null, distanceM: null })).toBeNull();
    expect(getSetCompletionIssue("weighted_bodyweight", { actualLoadKg: null, actualReps: 8, actualRpe: null, durationSeconds: null, distanceM: null })).not.toBeNull();
    expect(getSetCompletionIssue("assisted_bodyweight", { actualLoadKg: 20, actualReps: 8, actualRpe: null, durationSeconds: null, distanceM: null })).toBeNull();
    expect(getSetCompletionIssue("duration", { actualLoadKg: null, actualReps: null, actualRpe: null, durationSeconds: 45, distanceM: null })).toBeNull();
    expect(getSetCompletionIssue("duration", { actualLoadKg: null, actualReps: null, actualRpe: null, durationSeconds: 0, distanceM: null })).not.toBeNull();
    expect(getSetCompletionIssue("distance_duration", { actualLoadKg: null, actualReps: null, actualRpe: null, durationSeconds: 600, distanceM: 1000 })).toBeNull();
    expect(getSetCompletionIssue("distance_duration", { actualLoadKg: null, actualReps: null, actualRpe: null, durationSeconds: 600, distanceM: null })).not.toBeNull();
    expect(getSetCompletionIssue("distance_load", { actualLoadKg: 40, actualReps: null, actualRpe: null, durationSeconds: null, distanceM: 30 })).toBeNull();
    expect(getSetCompletionIssue("distance_load", { actualLoadKg: 40, actualReps: null, actualRpe: null, durationSeconds: null, distanceM: null })).not.toBeNull();
  });

  it("handles stale versions as conflicts and applies mutation retries idempotently", async () => {
    const started = await startWorkout(handle.db, alice);
    if (!started.ok) throw new Error(started.error);
    const workoutId = started.workoutId;

    const firstPayload = payload(1, randomUUID(), [exerciseInput("bench", [setInput({ actualLoadKg: 60, actualReps: 5 })])]);
    const first = expectOk(await syncWorkout(handle.db, alice.id, workoutId, firstPayload));
    expect(first.version).toBe(2);

    // Retry of the exact same mutation (same mutationId) after a lost response.
    const retry = await syncWorkout(handle.db, alice.id, workoutId, firstPayload);
    const retryWorkout = expectOk(retry);
    expect(retryWorkout.version).toBe(2);
    expect(retryWorkout.exercises[0].sets[0].actualReps).toBe(5);
    const rowsAfterRetry = await handle.db.select().from(workoutSets);
    expect(rowsAfterRetry).toHaveLength(1);

    // Stale version with a new mutation id conflicts and returns the latest state.
    const stale = await syncWorkout(
      handle.db,
      alice.id,
      workoutId,
      payload(1, randomUUID(), [exerciseInput("bench", [setInput({ actualReps: 10 })])]),
    );
    expect(stale.ok).toBe(false);
    if (stale.ok || stale.code !== "conflict") throw new Error("Expected conflict result");
    expect(stale.workout.version).toBe(2);
    expect(stale.workout.exercises[0].sets[0].actualReps).toBe(5);

    // A stale version is still rejected even after a conflict was returned.
    const latest = await syncWorkout(
      handle.db,
      alice.id,
      workoutId,
      payload(2, randomUUID(), [exerciseInput("bench", [setInput({ actualReps: 8 })])]),
    );
    expect(expectOk(latest).version).toBe(3);

    // Invalid payloads are reported as validation errors.
    const blankTitle = await syncWorkout(handle.db, alice.id, workoutId, payload(3, randomUUID(), [], "   "));
    expect(blankTitle.ok).toBe(false);
    if (!blankTitle.ok) expect(blankTitle.code).toBe("validation");

    const duplicateExercise = await syncWorkout(handle.db, alice.id, workoutId, {
      version: 3,
      mutationId: randomUUID(),
      title: "Dup",
      exercises: (() => {
        const entry = exerciseInput("bench");
        return [entry, { ...entry }];
      })(),
    });
    expect(duplicateExercise.ok).toBe(false);
    if (!duplicateExercise.ok) expect(duplicateExercise.code).toBe("validation");
  });

  it("finishes and abandons workouts with version checks and blocks further edits", async () => {
    const started = await startWorkout(handle.db, alice);
    if (!started.ok) throw new Error(started.error);
    const workoutId = started.workoutId;

    expect(await finishWorkout(handle.db, alice.id, workoutId, 0)).toMatchObject({ ok: false, code: "validation" });
    const staleFinish = await finishWorkout(handle.db, alice.id, workoutId, 2);
    expect(staleFinish.ok).toBe(false);
    if (staleFinish.ok || staleFinish.code !== "conflict") throw new Error("Expected conflict result");
    expect(staleFinish.workout.status).toBe("active");

    const done = expectOk(await finishWorkout(handle.db, alice.id, workoutId, 1));
    expect(done.status).toBe("completed");
    expect(done.version).toBe(2);
    expect(done.endAt).not.toBeNull();
    expect(new Date(done.endAt as string).getTime()).toBeGreaterThanOrEqual(new Date(done.startAt).getTime());

    const syncAfterFinish = await syncWorkout(handle.db, alice.id, workoutId, payload(2, randomUUID()));
    expect(syncAfterFinish.ok).toBe(false);
    if (syncAfterFinish.ok || syncAfterFinish.code !== "not_active") {
      throw new Error("Expected not_active result");
    }
    expect(syncAfterFinish.workout.status).toBe("completed");
    const finishAgain = await finishWorkout(handle.db, alice.id, workoutId, 2);
    expect(finishAgain.ok).toBe(false);
    if (!finishAgain.ok) expect(finishAgain.code).toBe("not_active");

    // Abandon flow.
    const second = await startWorkout(handle.db, alice);
    if (!second.ok) throw new Error(second.error);
    expect(second.workoutId).not.toBe(workoutId);
    const abandoned = expectOk(await abandonWorkout(handle.db, alice.id, second.workoutId, 1));
    expect(abandoned.status).toBe("abandoned");
    expect(abandoned.endAt).toBeNull();
    expect(abandoned.version).toBe(2);

    const syncAfterAbandon = await syncWorkout(handle.db, alice.id, second.workoutId, payload(2, randomUUID()));
    expect(syncAfterAbandon.ok).toBe(false);
    if (!syncAfterAbandon.ok) expect(syncAfterAbandon.code).toBe("not_active");
    const abandonAgain = await abandonWorkout(handle.db, alice.id, second.workoutId, 2);
    expect(abandonAgain.ok).toBe(false);
    if (!abandonAgain.ok) expect(abandonAgain.code).toBe("not_active");

    // After finishing/abandoning, a new active workout can be started.
    const third = await startWorkout(handle.db, alice);
    expect(third.ok).toBe(true);
    if (third.ok) expect(third.resumed).toBe(false);
  });

  it("checks same-origin helper behavior for mutating requests", () => {
    const request = new Request("http://localhost:3000/api/workouts/x", {
      method: "PATCH",
      headers: { origin: "http://localhost:3000" },
    });
    expect(isSameOrigin(request)).toBe(true);
    expect(
      isSameOrigin(
        new Request("http://localhost:3000/api/workouts/x", {
          method: "PATCH",
          headers: { origin: "https://evil.example" },
        }),
      ),
    ).toBe(false);
    expect(isSameOrigin(new Request("http://localhost:3000/api/workouts/x", { method: "PATCH" }))).toBe(true);
    expect(
      isSameOrigin(
        new Request("http://localhost:3000/api/workouts/x", {
          method: "PATCH",
          headers: { origin: "not a url" },
        }),
      ),
    ).toBe(false);
    // Production servers can report a different host in request.url than the
    // browser's Host header; compare against Host / X-Forwarded-Host instead.
    expect(
      isSameOrigin(
        new Request("http://localhost:3000/api/workouts/x", {
          method: "PATCH",
          headers: { origin: "http://127.0.0.1:3100", host: "127.0.0.1:3100" },
        }),
      ),
    ).toBe(true);
    expect(
      isSameOrigin(
        new Request("http://127.0.0.1:3100/api/workouts/x", {
          method: "PATCH",
          headers: {
            origin: "https://replab.example",
            host: "localhost:3100",
            "x-forwarded-host": "replab.example, proxy.internal",
          },
        }),
      ),
    ).toBe(true);
  });
});
