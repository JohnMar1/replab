import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import type { DbHandle } from "@/lib/db";
import { checkIns, consents, workouts } from "@/lib/db/schema";
import {
  deleteWorkoutCheckIn,
  getWorkoutCheckIn,
  upsertWorkoutCheckIn,
} from "@/lib/context/check-ins";
import {
  abandonWorkout,
  finishWorkout,
  getWorkoutDetail,
  startWorkout,
  syncWorkout,
} from "@/lib/workouts/service";
import { createTestDb, createTestUser } from "./helpers/db";

async function startEmpty(handle: DbHandle, user: { id: string; timezone: string }) {
  const result = await startWorkout(handle.db, user);
  if (!result.ok) throw new Error(result.error);
  return result.workoutId;
}

describe("pre-workout check-ins", () => {
  let handle: DbHandle;
  let alice: Awaited<ReturnType<typeof createTestUser>>;
  let bob: Awaited<ReturnType<typeof createTestUser>>;

  beforeEach(async () => {
    handle = await createTestDb();
    alice = await createTestUser(handle, "alice@example.com");
    bob = await createTestUser(handle, "bob@example.com");
  });

  afterEach(async () => {
    await handle.close();
  });

  it("saves partial context, preserves null vs zero, and records consent once", async () => {
    const workoutId = await startEmpty(handle, alice);
    expect(await getWorkoutCheckIn(handle.db, alice.id, workoutId)).toBeNull();

    const saved = await upsertWorkoutCheckIn(handle.db, alice.id, workoutId, {
      sleepHours: 7.5,
      energy: 4,
      mealTimingMinutes: 90,
      mealStatus: "light",
      caffeineUsed: true,
      caffeineMg: 120,
      notes: "   ",
      tags: "late meal, Busy day, late meal",
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.checkIn).toMatchObject({
      workoutId,
      sleepHours: 7.5,
      sleepQuality: null,
      energy: 4,
      mealTimingMinutes: 90,
      mealStatus: "light",
      caffeineUsed: true,
      caffeineMg: 120,
      stress: null,
      hydrationFeeling: null,
      soreness: null,
      notes: null,
      tags: ["late meal", "Busy day"],
      retrospective: false,
    });

    const consentRows = await handle.db
      .select()
      .from(consents)
      .where(
        and(
          eq(consents.userId, alice.id),
          eq(consents.purpose, "optional_context"),
          isNull(consents.withdrawnAt),
        ),
      );
    expect(consentRows).toHaveLength(1);
    expect(consentRows[0].version).toBe("1");

    // Updating keeps the same row, allows zero, and leaves unset fields unknown.
    const updated = await upsertWorkoutCheckIn(handle.db, alice.id, workoutId, {
      sleepHours: 0,
      energy: null,
      caffeineUsed: false,
      caffeineMg: null,
      mealStatus: "prefer_not_to_say",
      stress: 2,
      hydrationFeeling: 3,
      soreness: 1,
      notes: "  solid warm-up  ",
      tags: ["travel"],
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.checkIn.id).toBe(saved.checkIn.id);
    expect(updated.checkIn.sleepHours).toBe(0);
    expect(updated.checkIn.sleepQuality).toBeNull();
    expect(updated.checkIn.energy).toBeNull();
    expect(updated.checkIn.mealTimingMinutes).toBeNull();
    expect(updated.checkIn.caffeineUsed).toBe(false);
    expect(updated.checkIn.caffeineMg).toBeNull();
    expect(updated.checkIn.mealStatus).toBe("prefer_not_to_say");
    expect(updated.checkIn.stress).toBe(2);
    expect(updated.checkIn.notes).toBe("solid warm-up");
    expect(updated.checkIn.tags).toEqual(["travel"]);

    const rows = await handle.db.select().from(checkIns);
    expect(rows).toHaveLength(1);
    const consentsAfterUpdate = await handle.db
      .select()
      .from(consents)
      .where(and(eq(consents.userId, alice.id), eq(consents.purpose, "optional_context")));
    expect(consentsAfterUpdate).toHaveLength(1);

    const readBack = await getWorkoutCheckIn(handle.db, alice.id, workoutId);
    expect(readBack).toEqual(updated.checkIn);
  });

  it("treats blank strings as unknown and validates ranges, ordinals and caffeine rules", async () => {
    const workoutId = await startEmpty(handle, alice);

    const blank = await upsertWorkoutCheckIn(handle.db, alice.id, workoutId, {
      sleepHours: "  ",
      mealTimingMinutes: "",
      energy: null,
      caffeineUsed: null,
      caffeineMg: "",
    });
    expect(blank.ok).toBe(true);
    if (blank.ok) {
      expect(blank.checkIn.sleepHours).toBeNull();
      expect(blank.checkIn.mealTimingMinutes).toBeNull();
      expect(blank.checkIn.caffeineUsed).toBeNull();
      expect(blank.checkIn.caffeineMg).toBeNull();
    }

    const invalidCases: Record<string, unknown>[] = [
      { caffeineUsed: false, caffeineMg: 90 },
      { caffeineUsed: null, caffeineMg: 90 },
      { caffeineUsed: true, caffeineMg: -10 },
      { sleepHours: -1 },
      { sleepHours: 25 },
      { energy: 6 },
      { energy: 2.5 },
      { stress: 0 },
      { hydrationFeeling: 10 },
      { soreness: -2 },
      { mealTimingMinutes: -5 },
      { mealTimingMinutes: 2000 },
      { mealStatus: "huge" },
      { notes: "x".repeat(1001) },
      { tags: ["ok", "bad tag that is far too long to be accepted"] },
      {
        tags: Array.from({ length: 11 }, (_, index) => `tag${index}`),
      },
    ];
    for (const input of invalidCases) {
      const result = await upsertWorkoutCheckIn(handle.db, alice.id, workoutId, input);
      expect(result.ok, JSON.stringify(input)).toBe(false);
      if (!result.ok) expect(result.code).toBe("validation");
    }

    const validZero = await upsertWorkoutCheckIn(handle.db, alice.id, workoutId, {
      sleepQuality: 1,
      caffeineUsed: true,
      caffeineMg: 0,
      mealStatus: "not_eaten",
    });
    expect(validZero.ok).toBe(true);
    if (validZero.ok) {
      expect(validZero.checkIn.sleepQuality).toBe(1);
      expect(validZero.checkIn.caffeineMg).toBe(0);
      expect(validZero.checkIn.caffeineUsed).toBe(true);
    }
  });

  it("marks completed and late entries as retrospective without rewriting earlier pre-workout entries", async () => {
    // Completed workout: new check-in is retrospective.
    const completedId = await startEmpty(handle, alice);
    const finished = await finishWorkout(handle.db, alice.id, completedId, 1);
    expect(finished.ok).toBe(true);
    const retrospective = await upsertWorkoutCheckIn(handle.db, alice.id, completedId, {
      energy: 3,
    });
    expect(retrospective.ok).toBe(true);
    if (retrospective.ok) expect(retrospective.checkIn.retrospective).toBe(true);

    // Active workout older than 6 hours is also retrospective.
    const oldId = await startEmpty(handle, alice);
    const sevenHoursAgo = new Date(Date.now() - 7 * 60 * 60 * 1000);
    await handle.db.update(workouts).set({ startAt: sevenHoursAgo }).where(eq(workouts.id, oldId));
    const late = await upsertWorkoutCheckIn(handle.db, alice.id, oldId, { sleepHours: 6 });
    expect(late.ok).toBe(true);
    if (late.ok) expect(late.checkIn.retrospective).toBe(true);

    // Pre-workout entry on a fresh active session stays non-retrospective even if edited after finishing.
    await abandonWorkout(handle.db, alice.id, oldId, 1);
    const freshId = await startEmpty(handle, alice);
    const pre = await upsertWorkoutCheckIn(handle.db, alice.id, freshId, { energy: 5 });
    expect(pre.ok).toBe(true);
    if (!pre.ok) return;
    expect(pre.checkIn.retrospective).toBe(false);
    const finishFresh = await finishWorkout(handle.db, alice.id, freshId, 1);
    expect(finishFresh.ok).toBe(true);
    const edited = await upsertWorkoutCheckIn(handle.db, alice.id, freshId, {
      energy: 5,
      notes: "updated later",
    });
    expect(edited.ok).toBe(true);
    if (edited.ok) {
      expect(edited.checkIn.retrospective).toBe(false);
      expect(edited.checkIn.notes).toBe("updated later");
    }
  });

  it("deletes only the check-in, keeps the workout, and rejects abandoned workouts", async () => {
    const workoutId = await startEmpty(handle, alice);
    const exerciseId = randomUUID();
    const setId = randomUUID();
    const synced = await syncWorkout(handle.db, alice.id, workoutId, {
      version: 1,
      mutationId: randomUUID(),
      title: "Keep me",
      exercises: [
        {
          id: exerciseId,
          exerciseId: "bench",
          sets: [{ id: setId, setType: "normal", actualLoadKg: 60, actualReps: 5 }],
        },
      ],
    });
    expect(synced.ok).toBe(true);

    expect(await deleteWorkoutCheckIn(handle.db, alice.id, workoutId)).toBe(false);
    const saved = await upsertWorkoutCheckIn(handle.db, alice.id, workoutId, { energy: 4 });
    expect(saved.ok).toBe(true);
    expect(await deleteWorkoutCheckIn(handle.db, alice.id, workoutId)).toBe(true);
    expect(await getWorkoutCheckIn(handle.db, alice.id, workoutId)).toBeNull();

    const workout = await getWorkoutDetail(handle.db, alice.id, workoutId);
    expect(workout?.title).toBe("Keep me");
    expect(workout?.exercises).toHaveLength(1);
    expect(workout?.exercises[0].sets).toHaveLength(1);

    expect((await abandonWorkout(handle.db, alice.id, workoutId, 2)).ok).toBe(true);
    const abandonedId = await startEmpty(handle, alice);
    expect(abandonedId).not.toBe(workoutId);
    expect((await abandonWorkout(handle.db, alice.id, abandonedId, 1)).ok).toBe(true);
    const onAbandoned = await upsertWorkoutCheckIn(handle.db, alice.id, abandonedId, { energy: 4 });
    expect(onAbandoned.ok).toBe(false);
    if (!onAbandoned.ok) expect(onAbandoned.code).toBe("validation");
    expect(await getWorkoutCheckIn(handle.db, alice.id, abandonedId)).toBeNull();
  });

  it("keeps check-ins private per user and rejects cross-user or missing workouts", async () => {
    const aliceWorkout = await startEmpty(handle, alice);
    const saved = await upsertWorkoutCheckIn(handle.db, alice.id, aliceWorkout, {
      energy: 4,
      notes: "private to alice",
    });
    expect(saved.ok).toBe(true);

    expect(await getWorkoutCheckIn(handle.db, bob.id, aliceWorkout)).toBeNull();
    const bobUpsert = await upsertWorkoutCheckIn(handle.db, bob.id, aliceWorkout, { energy: 1 });
    expect(bobUpsert.ok).toBe(false);
    if (!bobUpsert.ok) expect(bobUpsert.code).toBe("not_found");
    expect(await deleteWorkoutCheckIn(handle.db, bob.id, aliceWorkout)).toBe(false);

    const bobConsents = await handle.db
      .select()
      .from(consents)
      .where(eq(consents.userId, bob.id));
    expect(bobConsents).toHaveLength(0);

    const missing = await upsertWorkoutCheckIn(handle.db, alice.id, randomUUID(), { energy: 3 });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.code).toBe("not_found");
    const malformed = await upsertWorkoutCheckIn(handle.db, alice.id, "not-a-uuid", { energy: 3 });
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) expect(malformed.code).toBe("not_found");

    // Alice's check-in is still intact after Bob's attempts.
    const readBack = await getWorkoutCheckIn(handle.db, alice.id, aliceWorkout);
    expect(readBack?.notes).toBe("private to alice");
  });
});
