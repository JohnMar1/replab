import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { DbHandle } from "@/lib/db";
import { experimentObservations, experimentVersions, experiments, workouts } from "@/lib/db/schema";
import { upsertWorkoutCheckIn } from "@/lib/context/check-ins";
import { listExerciseRefs } from "@/lib/analytics/engine";
import { loadAnalyticsWorkouts } from "@/lib/analytics/repository";
import type { AnalyticsWorkout } from "@/lib/analytics/types";
import {
  classifyExperimentTiming,
  evaluateExperiment,
  type ExperimentCriteria,
} from "@/lib/experiments/engine";
import {
  createExperiment,
  deleteExperiment,
  getExperimentDetailView,
  getExperimentResults,
  listExperimentSummaries,
  setExperimentArchived,
  updateExperiment,
  type ExperimentMutationResult,
} from "@/lib/experiments/service";
import {
  finishWorkout,
  startWorkout,
  syncWorkout,
  type WorkoutDetail,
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
) {
  return { id: randomUUID(), exerciseId, sets };
}

function payload(
  version: number,
  mutationId = randomUUID(),
  exercises: Record<string, unknown>[] = [],
  title = "Session",
) {
  return { version, mutationId, title, exercises };
}

function expectWorkoutOk(result: WorkoutMutationResult): WorkoutDetail {
  if (!result.ok) throw new Error(`Expected workout ok, got ${result.code}: ${result.error}`);
  return result.workout;
}

function expectExperimentOk(result: ExperimentMutationResult) {
  if (!result.ok) throw new Error(`Expected experiment ok, got ${result.code}: ${result.error}`);
  return result;
}

async function startEmpty(handle: DbHandle, user: { id: string; timezone: string }) {
  const result = await startWorkout(handle.db, user);
  if (!result.ok) throw new Error(result.error);
  return result.workoutId;
}

async function completedSession(
  handle: DbHandle,
  user: { id: string; timezone: string },
  options: {
    startAt: string;
    load: number;
    reps?: number;
    exerciseId?: string;
    title?: string;
    sleepHours?: number | null;
    energy?: number | null;
  },
) {
  const workoutId = await startEmpty(handle, user);
  const repCount = options.reps ?? 5;
  const start = new Date(options.startAt);
  const entry = exerciseInput(options.exerciseId ?? "bench", [
    setInput({
      actualLoadKg: options.load,
      actualReps: repCount,
      completedAt: new Date(start.getTime() + 10 * 60 * 1000).toISOString(),
    }),
  ]);
  expectWorkoutOk(
    await syncWorkout(
      handle.db,
      user.id,
      workoutId,
      payload(1, randomUUID(), [entry], options.title ?? "Bench session"),
    ),
  );
  if (options.sleepHours !== undefined || options.energy !== undefined) {
    const checkIn = await upsertWorkoutCheckIn(handle.db, user.id, workoutId, {
      sleepHours: options.sleepHours ?? null,
      energy: options.energy ?? null,
    });
    if (!checkIn.ok) throw new Error(checkIn.error);
  }
  expectWorkoutOk(await finishWorkout(handle.db, user.id, workoutId, 2));
  const end = new Date(start.getTime() + 45 * 60 * 1000);
  await handle.db
    .update(workouts)
    .set({ startAt: start, endAt: end })
    .where(eq(workouts.id, workoutId));
  return workoutId;
}

async function exerciseKeyFor(
  handle: DbHandle,
  userId: string,
  exerciseId = "bench",
): Promise<string> {
  const loaded = await loadAnalyticsWorkouts(handle.db, userId);
  const ref = listExerciseRefs(loaded).find((item) => item.exerciseId === exerciseId);
  if (!ref) throw new Error(`No completed exercise ref for ${exerciseId}`);
  return ref.key;
}

function baseInput(exerciseKey: string, overrides: Record<string, unknown> = {}) {
  return {
    title: "Sleep and bench performance",
    question: "How does my bench e1RM vary with sleep duration?",
    factor: "sleep_hours",
    exerciseKey,
    outcome: "e1rm",
    filters: {
      routine: "all",
      position: "all",
      repMin: null,
      repMax: null,
      rpeMin: null,
      rpeMax: null,
    },
    targetN: 10,
    dateRangeStart: "2020-01-01",
    dateRangeEnd: "2020-01-31",
    ...overrides,
  };
}

function pureBenchWorkout(index: number, sleepHours: number | null, load: number): AnalyticsWorkout {
  const startAt = `2026-11-${String((index % 20) + 1).padStart(2, "0")}T18:00:00.000Z`;
  const startMs = new Date(startAt).getTime();
  return {
    id: `pure-${index}`,
    title: "Bench",
    status: "completed",
    sourceRoutineId: null,
    planSnapshot: null,
    startAt,
    endAt: new Date(startMs + 45 * 60 * 1000).toISOString(),
    timezone: "UTC",
    context:
      sleepHours === null
        ? null
        : {
            sleepHours,
            sleepQuality: null,
            energy: null,
            mealTimingMinutes: null,
            mealStatus: null,
            caffeineUsed: null,
            caffeineMg: null,
            stress: null,
            hydrationFeeling: null,
            soreness: null,
            notes: null,
            tags: [],
          },
    exercises: [
      {
        id: `pure-entry-${index}`,
        exerciseId: "bench",
        loggedPosition: 0,
        snapshot: {
          name: "Barbell bench press",
          equipment: "Barbell",
          metric: "load",
          convention: "total",
        },
        restSeconds: null,
        notes: null,
        sets: [
          {
            id: `pure-set-${index}`,
            setIndex: 0,
            setType: "normal",
            actualLoadKg: load,
            actualReps: 5,
            actualRpe: null,
            durationSeconds: null,
            distanceM: null,
            completedAt: new Date(startMs + 10 * 60 * 1000).toISOString(),
            note: null,
          },
        ],
      },
    ],
    source: "real",
  };
}

describe("observational experiment timing and pure evaluation", () => {
  it("labels retrospective, prospective and overlapping date windows without causal claims", () => {
    const retrospective = classifyExperimentTiming(
      { dateRangeStart: "2020-01-01", dateRangeEnd: "2020-01-31", timezone: "UTC" },
      "2026-12-17T12:00:00.000Z",
    );
    expect(retrospective.kind).toBe("retrospective");
    expect(retrospective.label).toBe("Retrospective");
    expect(retrospective.description).toContain("not a pre-registered prediction");

    const prospective = classifyExperimentTiming(
      { dateRangeStart: "2026-12-18", dateRangeEnd: null, timezone: "UTC" },
      "2026-12-17T12:00:00.000Z",
    );
    expect(prospective.kind).toBe("prospective");

    const mixed = classifyExperimentTiming(
      { dateRangeStart: null, dateRangeEnd: null, timezone: "UTC" },
      "2026-12-17T12:00:00.000Z",
    );
    expect(mixed.kind).toBe("mixed");

    const overlapping = classifyExperimentTiming(
      { dateRangeStart: "2026-12-01", dateRangeEnd: "2026-12-31", timezone: "UTC" },
      "2026-12-17T12:00:00.000Z",
    );
    expect(overlapping.kind).toBe("mixed");
  });

  it("reaches descriptive status only with 8+ observations per group and reports unsupported outcomes", () => {
    const baseCriteria: ExperimentCriteria = {
      factor: "sleep_hours",
      categories: ["7 h or more", "Under 7 h"],
      factorDescription: "Sleep duration groups",
      exerciseKey: "bench|load|total",
      exerciseName: "Barbell bench press",
      metric: "load",
      convention: "total",
      outcome: "e1rm",
      filters: {
        routine: "all",
        position: "all",
        repMin: null,
        repMax: null,
        rpeMin: null,
        rpeMax: null,
      },
      routineLabel: null,
      targetN: 16,
      dateRangeStart: "2026-11-01",
      dateRangeEnd: "2026-11-30",
      timezone: "UTC",
    };
    const workouts: AnalyticsWorkout[] = [];
    for (let index = 0; index < 8; index += 1) {
      workouts.push(pureBenchWorkout(1 + index * 2, 8, 80 + index));
      workouts.push(pureBenchWorkout(2 + index * 2, 5.5, 70 + index));
    }
    // One missing-context session must stay outside both groups.
    workouts.push(pureBenchWorkout(19, null, 90));

    const evaluation = evaluateExperiment(
      workouts,
      baseCriteria,
      "2026-12-17T12:00:00.000Z",
    );
    expect(evaluation.supported).toBe(true);
    expect(evaluation.timing.kind).toBe("retrospective");
    expect(evaluation.includedCount).toBe(16);
    expect(evaluation.excludedCount).toBe(1);
    expect(evaluation.missingContext).toBe(1);
    expect(evaluation.groups.map((group) => group.n)).toEqual([8, 8]);
    expect(evaluation.groups[0].median).toBeGreaterThan(evaluation.groups[1].median ?? 0);
    expect(evaluation.difference).not.toBeNull();
    expect(evaluation.status).toBe("Descriptive comparison");
    expect(evaluation.caveats.join(" ")).toContain("not proof of cause and effect");
    expect(evaluation.excludedReasons).toEqual([
      { reason: "missing_context", label: "Missing check-in context for this factor", count: 1 },
    ]);

    const unsupported = evaluateExperiment(
      workouts,
      { ...baseCriteria, outcome: "total_duration" },
      "2026-12-17T12:00:00.000Z",
    );
    expect(unsupported.supported).toBe(false);
    expect(unsupported.unsupportedReason).toContain("not supported");
    expect(unsupported.includedCount).toBe(0);
    expect(unsupported.difference).toBeNull();
  });
});

describe("observational experiments persistence and membership", () => {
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

  it("creates, versions, archives, repeats and deletes experiments with ownership isolation", async () => {
    await completedSession(handle, alice, {
      startAt: "2020-01-05T18:00:00.000Z",
      load: 80,
      sleepHours: 8,
    });
    const key = await exerciseKeyFor(handle, alice.id);
    const aliceWorkouts = await loadAnalyticsWorkouts(handle.db, alice.id);
    const workoutId = aliceWorkouts[0].id;

    // Validation: unsupported outcome for load, invalid date order, target and routine.
    const badOutcome = await createExperiment(
      handle.db,
      alice.id,
      baseInput(key, { outcome: "total_duration" }),
    );
    expect(badOutcome.ok).toBe(false);
    if (!badOutcome.ok) expect(badOutcome.error).toContain("not supported");

    const badDates = await createExperiment(
      handle.db,
      alice.id,
      baseInput(key, { dateRangeStart: "2020-02-01", dateRangeEnd: "2020-01-01" }),
    );
    expect(badDates.ok).toBe(false);
    if (!badDates.ok) expect(badDates.error).toContain("End date");

    const badRoutine = await createExperiment(
      handle.db,
      alice.id,
      baseInput(key, {
        filters: {
          routine: "missing-routine",
          position: "all",
          repMin: null,
          repMax: null,
          rpeMin: null,
          rpeMax: null,
        },
      }),
    );
    expect(badRoutine.ok).toBe(false);
    if (!badRoutine.ok) expect(badRoutine.error).toContain("routine filter");

    const unknownExercise = await createExperiment(
      handle.db,
      alice.id,
      baseInput("missing|load|total"),
    );
    expect(unknownExercise.ok).toBe(false);
    if (!unknownExercise.ok) expect(unknownExercise.error).toContain("completed workouts");

    // Create version 1.
    const created = expectExperimentOk(
      await createExperiment(handle.db, alice.id, baseInput(key)),
    );
    expect(created.version).toBe(1);
    const experimentId = created.experimentId;

    const detail = await getExperimentDetailView(handle.db, alice.id, experimentId);
    expect(detail).not.toBeNull();
    expect(detail?.registrationVersion).toBe(1);
    expect(detail?.currentTiming.kind).toBe("retrospective");
    expect(detail?.versions).toHaveLength(1);
    expect(detail?.versions[0].criteria).toMatchObject({
      factor: "sleep_hours",
      categories: ["7 h or more", "Under 7 h"],
      exerciseKey: key,
      exerciseName: "Barbell bench press",
      outcome: "e1rm",
      routineLabel: null,
      targetN: 10,
      dateRangeStart: "2020-01-01",
      dateRangeEnd: "2020-01-31",
    });
    expect(detail?.filterSummary).toContain("Any routine");

    const initialObservations = await handle.db
      .select()
      .from(experimentObservations)
      .where(eq(experimentObservations.experimentId, experimentId));
    expect(initialObservations).toHaveLength(1);
    expect(initialObservations[0]).toMatchObject({
      workoutId,
      criteriaVersion: 1,
      included: true,
      reason: null,
    });

    // Metadata-only edit must not create a new criteria version.
    const metadataEdit = expectExperimentOk(
      await updateExperiment(handle.db, alice.id, experimentId, {
        ...baseInput(key),
        title: "Sleep and bench e1RM",
        question: "Updated question without changing criteria.",
      }),
    );
    expect(metadataEdit.version).toBe(1);
    const versionsAfterMetadata = await handle.db
      .select()
      .from(experimentVersions)
      .where(eq(experimentVersions.experimentId, experimentId));
    expect(versionsAfterMetadata).toHaveLength(1);

    // Changing functional criteria records version 2 and keeps the version 1 snapshot.
    const criteriaEdit = expectExperimentOk(
      await updateExperiment(handle.db, alice.id, experimentId, {
        ...baseInput(key),
        title: "Sleep and bench e1RM",
        outcome: "volume_load",
        targetN: 12,
        dateRangeStart: "2020-01-01",
        dateRangeEnd: "2020-01-31",
      }),
    );
    expect(criteriaEdit.version).toBe(2);
    const versionsAfterCriteria = await handle.db
      .select()
      .from(experimentVersions)
      .where(eq(experimentVersions.experimentId, experimentId))
      .orderBy(experimentVersions.version);
    expect(versionsAfterCriteria.map((row) => row.version)).toEqual([1, 2]);
    expect(versionsAfterCriteria[0].criteria).toMatchObject({ outcome: "e1rm", targetN: 10 });
    expect(versionsAfterCriteria[1].criteria).toMatchObject({ outcome: "volume_load", targetN: 12 });
    const versionOneObservations = await handle.db
      .select()
      .from(experimentObservations)
      .where(
        and(
          eq(experimentObservations.experimentId, experimentId),
          eq(experimentObservations.criteriaVersion, 1),
        ),
      );
    const versionTwoObservations = await handle.db
      .select()
      .from(experimentObservations)
      .where(
        and(
          eq(experimentObservations.experimentId, experimentId),
          eq(experimentObservations.criteriaVersion, 2),
        ),
      );
    expect(versionOneObservations).toHaveLength(1);
    expect(versionTwoObservations).toHaveLength(1);

    // Repeating pre-fills a separate experiment with its own version 1.
    const repeated = expectExperimentOk(
      await createExperiment(handle.db, alice.id, {
        ...baseInput(key),
        title: "Sleep and bench e1RM (repeat)",
      }),
    );
    expect(repeated.experimentId).not.toBe(experimentId);
    expect(repeated.version).toBe(1);

    // Another account cannot read, mutate, archive, delete or list Alice's experiment.
    expect(await getExperimentDetailView(handle.db, bob.id, experimentId)).toBeNull();
    expect(await getExperimentResults(handle.db, bob.id, experimentId)).toBeNull();
    const bobUpdate = await updateExperiment(handle.db, bob.id, experimentId, baseInput(key));
    expect(bobUpdate.ok).toBe(false);
    if (!bobUpdate.ok) expect(bobUpdate.code).toBe("not_found");
    expect(await setExperimentArchived(handle.db, bob.id, experimentId, true)).toBe(false);
    expect(await deleteExperiment(handle.db, bob.id, experimentId)).toBe(false);
    const bobList = await listExperimentSummaries(handle.db, bob.id);
    expect(bobList.experiments).toHaveLength(0);
    expect(bobList.availableExerciseCount).toBe(0);

    const aliceList = await listExperimentSummaries(handle.db, alice.id);
    expect(aliceList.availableExerciseCount).toBe(1);
    expect(aliceList.experiments).toHaveLength(2);
    const summary = aliceList.experiments.find((item) => item.id === experimentId);
    expect(summary).toMatchObject({
      registrationVersion: 2,
      factor: "sleep_hours",
      exerciseName: "Barbell bench press",
      includedCount: 1,
      targetN: 12,
    });

    // Archive blocks edits but keeps results readable; restore allows editing again.
    expect(await setExperimentArchived(handle.db, alice.id, experimentId, true)).toBe(true);
    const archivedDetail = await getExperimentDetailView(handle.db, alice.id, experimentId);
    expect(archivedDetail?.status).toBe("archived");
    expect(archivedDetail?.archivedAt).not.toBeNull();
    const archivedEdit = await updateExperiment(handle.db, alice.id, experimentId, baseInput(key));
    expect(archivedEdit.ok).toBe(false);
    if (!archivedEdit.ok) expect(archivedEdit.error).toContain("Archived experiments are read-only");
    const archivedResults = await getExperimentResults(handle.db, alice.id, experimentId);
    expect(archivedResults?.result.includedCount).toBe(1);
    expect(await setExperimentArchived(handle.db, alice.id, experimentId, false)).toBe(true);
    expect((await getExperimentDetailView(handle.db, alice.id, experimentId))?.status).toBe("active");

    // Delete cascades versions and membership rows.
    expect(await deleteExperiment(handle.db, alice.id, experimentId)).toBe(true);
    expect(await deleteExperiment(handle.db, alice.id, experimentId)).toBe(false);
    expect(await getExperimentDetailView(handle.db, alice.id, experimentId)).toBeNull();
    expect(
      await handle.db
        .select()
        .from(experimentVersions)
        .where(eq(experimentVersions.experimentId, experimentId)),
    ).toHaveLength(0);
    expect(
      await handle.db
        .select()
        .from(experimentObservations)
        .where(eq(experimentObservations.experimentId, experimentId)),
    ).toHaveLength(0);
    // Repeating experiment remains independent of the deleted one.
    expect(await getExperimentDetailView(handle.db, alice.id, repeated.experimentId)).not.toBeNull();
    expect(
      await handle.db.select().from(experiments).where(eq(experiments.id, repeated.experimentId)),
    ).toHaveLength(1);
  });

  it("records traceable included/excluded membership and updates gating as observations arrive", async () => {
    const ids: Record<string, string> = {};
    ids.good1 = await completedSession(handle, alice, {
      startAt: "2020-01-02T18:00:00.000Z",
      load: 80,
      sleepHours: 8,
    });
    ids.good2 = await completedSession(handle, alice, {
      startAt: "2020-01-04T18:00:00.000Z",
      load: 82.5,
      sleepHours: 8,
    });
    ids.good3 = await completedSession(handle, alice, {
      startAt: "2020-01-06T18:00:00.000Z",
      load: 85,
      sleepHours: 8,
    });
    ids.short1 = await completedSession(handle, alice, {
      startAt: "2020-01-08T18:00:00.000Z",
      load: 75,
      sleepHours: 6,
    });
    ids.short2 = await completedSession(handle, alice, {
      startAt: "2020-01-10T18:00:00.000Z",
      load: 77.5,
      sleepHours: 6,
    });
    ids.missing = await completedSession(handle, alice, {
      startAt: "2020-01-12T18:00:00.000Z",
      load: 80,
    });
    ids.squat = await completedSession(handle, alice, {
      startAt: "2020-01-14T18:00:00.000Z",
      load: 100,
      exerciseId: "squat",
      sleepHours: 8,
    });
    ids.outside = await completedSession(handle, alice, {
      startAt: "2020-02-02T18:00:00.000Z",
      load: 70,
      sleepHours: 6,
    });

    const key = await exerciseKeyFor(handle, alice.id);
    const created = expectExperimentOk(
      await createExperiment(handle.db, alice.id, baseInput(key)),
    );
    const experimentId = created.experimentId;

    const first = await getExperimentResults(handle.db, alice.id, experimentId);
    expect(first).not.toBeNull();
    const result = first!.result;
    expect(result.totalCompletedWorkouts).toBe(8);
    expect(result.includedCount).toBe(5);
    expect(result.excludedCount).toBe(3);
    expect(result.missingContext).toBe(1);
    expect(result.groups.map((group) => group.n)).toEqual([3, 2]);
    expect(result.difference).toBeNull();
    expect(result.status).toBe("Insufficient observations");
    expect(result.timing.kind).toBe("retrospective");
    expect(result.excludedReasons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reason: "outside_date_range", count: 1 }),
        expect.objectContaining({ reason: "exercise_not_logged", count: 1 }),
        expect.objectContaining({ reason: "missing_context", count: 1 }),
      ]),
    );
    expect(result.observations).toHaveLength(8);

    const missingRow = result.observations.find((row) => row.workoutId === ids.missing);
    expect(missingRow).toMatchObject({
      included: false,
      reason: "missing_context",
      value: expect.any(Number),
    });
    const outsideRow = result.observations.find((row) => row.workoutId === ids.outside);
    expect(outsideRow).toMatchObject({ included: false, reason: "outside_date_range" });
    const squatRow = result.observations.find((row) => row.workoutId === ids.squat);
    expect(squatRow).toMatchObject({ included: false, reason: "exercise_not_logged" });
    const includedRow = result.observations.find((row) => row.workoutId === ids.good1);
    expect(includedRow).toMatchObject({
      included: true,
      reason: null,
      group: 0,
      groupLabel: "7 h or more",
    });

    const stored = await handle.db
      .select()
      .from(experimentObservations)
      .where(eq(experimentObservations.experimentId, experimentId));
    expect(stored).toHaveLength(8);
    expect(stored.filter((row) => row.included)).toHaveLength(5);
    expect(stored.find((row) => row.workoutId === ids.squat)).toMatchObject({
      included: false,
      reason: "exercise_not_logged",
      criteriaVersion: 1,
    });

    // Add a third short-sleep session; membership updates without duplicating rows.
    ids.short3 = await completedSession(handle, alice, {
      startAt: "2020-01-16T18:00:00.000Z",
      load: 80,
      reps: 8,
      sleepHours: 6,
    });
    const second = await getExperimentResults(handle.db, alice.id, experimentId);
    expect(second?.result.includedCount).toBe(6);
    expect(second?.result.groups.map((group) => group.n)).toEqual([3, 3]);
    expect(second?.result.status).toBe("Exploratory comparison");
    expect(second?.result.difference).not.toBeNull();
    expect(second?.result.differencePercent).not.toBeNull();
    const storedAfter = await handle.db
      .select()
      .from(experimentObservations)
      .where(eq(experimentObservations.experimentId, experimentId));
    expect(storedAfter).toHaveLength(9);
    expect(new Set(storedAfter.map((row) => row.workoutId)).size).toBe(9);

    // A new criteria version applies the rep filter and leaves version 1 rows intact.
    const updated = expectExperimentOk(
      await updateExperiment(handle.db, alice.id, experimentId, {
        ...baseInput(key),
        filters: {
          routine: "all",
          position: "all",
          repMin: null,
          repMax: 5,
          rpeMin: null,
          rpeMax: null,
        },
      }),
    );
    expect(updated.version).toBe(2);
    const filtered = await getExperimentResults(handle.db, alice.id, experimentId);
    expect(filtered?.result.includedCount).toBe(5);
    expect(filtered?.result.groups.map((group) => group.n)).toEqual([3, 2]);
    expect(filtered?.result.status).toBe("Insufficient observations");
    expect(filtered?.result.difference).toBeNull();
    expect(filtered?.result.excludedReasons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reason: "rep_range_filter", count: 1 }),
      ]),
    );
    const filteredRow = filtered?.result.observations.find((row) => row.workoutId === ids.short3);
    expect(filteredRow).toMatchObject({ included: false, reason: "rep_range_filter" });

    const v1Rows = await handle.db
      .select()
      .from(experimentObservations)
      .where(
        and(
          eq(experimentObservations.experimentId, experimentId),
          eq(experimentObservations.criteriaVersion, 1),
        ),
      );
    const v2Rows = await handle.db
      .select()
      .from(experimentObservations)
      .where(
        and(
          eq(experimentObservations.experimentId, experimentId),
          eq(experimentObservations.criteriaVersion, 2),
        ),
      );
    expect(v1Rows).toHaveLength(9);
    expect(v2Rows).toHaveLength(9);
    expect(v2Rows.find((row) => row.workoutId === ids.short3)?.reason).toBe("rep_range_filter");
  });
});
