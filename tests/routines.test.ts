import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isNull } from "drizzle-orm";
import type { DbHandle } from "@/lib/db";
import { exercises } from "@/lib/db/schema";
import { seedBuiltInExercises } from "@/lib/db/seed";
import { builtInExercises } from "@/lib/exercises/builtin";
import {
  archiveCustomExercise,
  createCustomExercise,
  getAccessibleExercise,
  listAccessibleExercises,
} from "@/lib/exercises/repository";
import {
  createRoutine,
  duplicateRoutine,
  getRoutineDetail,
  listRoutines,
  RoutineValidationError,
  setRoutineArchived,
  updateRoutine,
  type RoutineWriteInput,
} from "@/lib/routines/service";
import { customExerciseSchema } from "@/lib/validation/exercises";
import { routineInputSchema } from "@/lib/validation/routines";
import { createTestDb, createTestUser } from "./helpers/db";

function plan(exerciseId: string, sets = 3, minReps = 5, maxReps = 8, restSeconds: number | null = 120): RoutineWriteInput["exercises"][number] {
  return {
    exerciseId,
    restSeconds,
    targets: Array.from({ length: sets }, () => ({
      setType: "normal" as const,
      targetRepsMin: minReps,
      targetRepsMax: maxReps,
      targetLoadKg: null,
      targetRpe: null,
      targetDurationSeconds: null,
      targetDistanceM: null,
    })),
  };
}

function routineInput(overrides: Partial<RoutineWriteInput> = {}): RoutineWriteInput {
  return {
    title: "Full body",
    description: "Three compound movements",
    folder: "Base",
    exercises: [plan("squat", 3, 5, 8), plan("bench", 3, 5, 8), plan("row", 3, 8, 12)],
    ...overrides,
  };
}

describe("exercise library", () => {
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

  it("seeds the built-in catalog idempotently", async () => {
    await seedBuiltInExercises(handle.db);
    const publicRows = await handle.db
      .select({ id: exercises.id })
      .from(exercises)
      .where(isNull(exercises.ownerId));
    expect(publicRows).toHaveLength(builtInExercises.length);
    const all = await handle.db.select().from(exercises);
    expect(all).toHaveLength(builtInExercises.length);
    expect(await listAccessibleExercises(handle.db, alice.id)).toHaveLength(builtInExercises.length);
  });

  it("searches by name, equipment and aliases, and filters by metric", async () => {
    const byName = await listAccessibleExercises(handle.db, alice.id, { search: "bench" });
    expect(byName.map((item) => item.id)).toEqual(["bench"]);

    const byEquipment = await listAccessibleExercises(handle.db, alice.id, { search: "cable" });
    expect(byEquipment.map((item) => item.id).sort()).toEqual(["lat_pulldown", "seated_cable_row", "triceps_pushdown"]);

    const byAlias = await listAccessibleExercises(handle.db, alice.id, { search: "ohp" });
    expect(byAlias.map((item) => item.id)).toEqual(["press"]);

    const bodyweight = await listAccessibleExercises(handle.db, alice.id, { metric: "reps" });
    expect(bodyweight.map((item) => item.id).sort()).toEqual(["chinup", "hanging_leg_raise", "pullup"]);

    const wildcard = await listAccessibleExercises(handle.db, alice.id, { search: "%%%" });
    expect(wildcard).toHaveLength(builtInExercises.length);
  });

  it("keeps custom exercises private to their owner and lets only the owner archive them", async () => {
    const custom = await createCustomExercise(handle.db, alice.id, {
      name: "Alpine press",
      metric: "load",
      convention: "per_side",
      equipment: "Kettlebells",
      primaryMuscles: ["Shoulders"],
      instructions: "Press a kettlebell overhead from a half-kneeling position.",
    });

    const aliceList = await listAccessibleExercises(handle.db, alice.id);
    expect(aliceList.some((item) => item.id === custom.id)).toBe(true);
    const bobList = await listAccessibleExercises(handle.db, bob.id);
    expect(bobList.some((item) => item.id === custom.id)).toBe(false);

    expect(await getAccessibleExercise(handle.db, alice.id, custom.id)).not.toBeNull();
    expect(await getAccessibleExercise(handle.db, bob.id, custom.id)).toBeNull();

    expect(await archiveCustomExercise(handle.db, bob.id, custom.id)).toBe(false);
    expect(await archiveCustomExercise(handle.db, alice.id, custom.id)).toBe(true);
    expect(await getAccessibleExercise(handle.db, alice.id, custom.id)).toBeNull();
    expect(await archiveCustomExercise(handle.db, alice.id, "bench")).toBe(false);
  });

  it("validates custom exercise and routine payloads", () => {
    expect(
      customExerciseSchema.safeParse({ name: "Sled push", equipment: "Sled", metric: "load", convention: "" }).success,
    ).toBe(false);
    expect(
      customExerciseSchema.safeParse({ name: "Sled push", equipment: "Sled", metric: "load", convention: "total" }).success,
    ).toBe(true);
    expect(
      customExerciseSchema.safeParse({ name: "Burpee", equipment: "", metric: "reps", convention: "total" }).success,
    ).toBe(false);
    expect(
      customExerciseSchema.safeParse({
        name: "Bad", equipment: "", metric: "reps", convention: "", primaryMuscles: ["NotAMuscle"],
      }).success,
    ).toBe(false);

    const valid = {
      title: "Push",
      description: null,
      folder: null,
      exercises: [{ exerciseId: "bench", sets: 3, minReps: 5, maxReps: 8, load: 60, rpe: 8, restSeconds: 120 }],
    };
    expect(routineInputSchema.safeParse(valid).success).toBe(true);
    expect(
      routineInputSchema.safeParse({ ...valid, exercises: [{ ...valid.exercises[0], maxReps: 4 }] }).success,
    ).toBe(false);
    expect(
      routineInputSchema.safeParse({ ...valid, exercises: [{ ...valid.exercises[0], load: -5 }] }).success,
    ).toBe(false);
    expect(
      routineInputSchema.safeParse({ ...valid, exercises: [{ ...valid.exercises[0], sets: 2.5 }] }).success,
    ).toBe(false);
    expect(routineInputSchema.safeParse({ ...valid, exercises: [] }).success).toBe(false);
    expect(routineInputSchema.safeParse({ ...valid, title: "  " }).success).toBe(false);
  });
});

describe("routine builder persistence and isolation", () => {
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

  it("creates, lists and reads a routine with ordered exercises and expanded target sets", async () => {
    const routineId = await createRoutine(handle.db, alice.id, routineInput());
    const detail = await getRoutineDetail(handle.db, alice.id, routineId);

    expect(detail?.title).toBe("Full body");
    expect(detail?.folder).toBe("Base");
    expect(detail?.exercises.map((item) => item.exerciseId)).toEqual(["squat", "bench", "row"]);
    expect(detail?.exercises.map((item) => item.position)).toEqual([0, 1, 2]);
    expect(detail?.exercises[0].sets).toHaveLength(3);
    expect(detail?.exercises[0].sets[0].targetRepsMin).toBe(5);
    expect(detail?.exercises[0].sets[0].targetRepsMax).toBe(8);
    expect(detail?.exercises[0].snapshot.name).toBe("Barbell back squat");

    const summaries = await listRoutines(handle.db, alice.id);
    expect(summaries).toHaveLength(1);
    expect(summaries[0].exerciseCount).toBe(3);
    expect(summaries[0].totalSets).toBe(9);
    expect(summaries[0].exercises[2]).toMatchObject({ name: "Barbell row", sets: 3, minReps: 8, maxReps: 12 });
  });

  it("rejects routines that reference unknown or another user's custom exercise", async () => {
    await expect(
      createRoutine(handle.db, alice.id, routineInput({ exercises: [plan("not-a-real-exercise")] })),
    ).rejects.toThrow(RoutineValidationError);

    const bobCustom = await createCustomExercise(handle.db, bob.id, {
      name: "Bob special",
      metric: "reps",
      convention: null,
      equipment: "Bodyweight",
      primaryMuscles: [],
      instructions: null,
    });
    await expect(
      createRoutine(handle.db, alice.id, routineInput({ exercises: [plan(bobCustom.id)] })),
    ).rejects.toThrow(RoutineValidationError);
  });

  it("updates owned routines by replacing the plan, and denies other users", async () => {
    const routineId = await createRoutine(handle.db, alice.id, routineInput());

    expect(await updateRoutine(handle.db, bob.id, routineId, routineInput({ title: "Hijacked" }))).toBe(false);
    expect((await getRoutineDetail(handle.db, alice.id, routineId))?.title).toBe("Full body");
    expect(await getRoutineDetail(handle.db, bob.id, routineId)).toBeNull();

    const changed = await updateRoutine(handle.db, alice.id, routineId, {
      title: "Upper focus",
      description: null,
      folder: null,
      exercises: [plan("bench", 4, 3, 6, 180), plan("press", 3, 6, 10, 90)],
    });
    expect(changed).toBe(true);
    const detail = await getRoutineDetail(handle.db, alice.id, routineId);
    expect(detail?.title).toBe("Upper focus");
    expect(detail?.description).toBeNull();
    expect(detail?.exercises.map((item) => item.exerciseId)).toEqual(["bench", "press"]);
    expect(detail?.exercises[0].sets).toHaveLength(4);
    expect(detail?.exercises[0].restSeconds).toBe(180);
  });

  it("duplicates and archives routines only for the owner", async () => {
    const routineId = await createRoutine(handle.db, alice.id, routineInput());

    expect(await duplicateRoutine(handle.db, bob.id, routineId)).toBeNull();
    const copyId = await duplicateRoutine(handle.db, alice.id, routineId);
    expect(copyId).toBeTruthy();
    expect(copyId).not.toBe(routineId);
    const copy = await getRoutineDetail(handle.db, alice.id, copyId!);
    expect(copy?.title).toBe("Full body (copy)");
    expect(copy?.exercises.map((item) => item.exerciseId)).toEqual(["squat", "bench", "row"]);
    expect(await listRoutines(handle.db, alice.id)).toHaveLength(2);

    expect(await setRoutineArchived(handle.db, bob.id, routineId, true)).toBe(false);
    expect(await setRoutineArchived(handle.db, alice.id, routineId, true)).toBe(true);
    expect(await listRoutines(handle.db, alice.id)).toHaveLength(1);
    expect(await listRoutines(handle.db, alice.id, { archived: true })).toHaveLength(1);
    expect(await updateRoutine(handle.db, alice.id, routineId, routineInput({ title: "Nope" }))).toBe(false);
    expect(await duplicateRoutine(handle.db, alice.id, routineId)).toBeNull();

    expect(await setRoutineArchived(handle.db, alice.id, routineId, false)).toBe(true);
    expect(await listRoutines(handle.db, alice.id)).toHaveLength(2);
  });
});
