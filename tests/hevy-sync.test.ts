import { createHmac, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkIns,
  exercises,
  hevyBodyMeasurements,
  hevyConnections,
  workoutExercises,
  workouts,
} from "@/lib/db/schema";
import { deleteHevyConnection, runHevySyncStep } from "@/lib/integrations/hevy/sync";
import { sealHevyCredentials } from "@/lib/integrations/hevy/credentials";
import { hevyWebhookUserId, verifyHevyWebhookSignature } from "@/lib/integrations/hevy/webhook";
import { createTestDb, createTestUser } from "./helpers/db";

const originalCredentialKey = process.env.HEVY_CREDENTIAL_ENCRYPTION_KEY;

afterEach(() => {
  if (originalCredentialKey === undefined) delete process.env.HEVY_CREDENTIAL_ENCRYPTION_KEY;
  else process.env.HEVY_CREDENTIAL_ENCRYPTION_KEY = originalCredentialKey;
  vi.unstubAllGlobals();
});

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function syntheticHevyFetch(input: RequestInfo | URL): Response {
  const url = new URL(String(input));
  if (url.pathname === "/v1/exercise_templates") {
    return jsonResponse({
      page: 1,
      page_count: 1,
      exercise_templates: [
        {
          id: "template-bench-1",
          title: "Barbell Bench Press",
          type: "weight_reps",
          primary_muscle_group: "chest",
          secondary_muscle_groups: ["triceps"],
          equipment: "barbell",
          is_custom: true,
        },
      ],
    });
  }
  if (url.pathname === "/v1/routine_folders") {
    return jsonResponse({ page: 1, page_count: 0, routine_folders: [] });
  }
  if (url.pathname === "/v1/routines") {
    return jsonResponse({ page: 1, page_count: 0, routines: [] });
  }
  if (url.pathname === "/v1/workouts/events") {
    return jsonResponse({ page: 1, page_count: 0, events: [] });
  }
  if (url.pathname === "/v1/body_measurements") {
    return jsonResponse({
      page: 1,
      page_count: 1,
      body_measurements: [{ date: "2026-12-01", weight_kg: 82.4, waist: 84 }],
    });
  }
  if (url.pathname === "/v1/workouts") {
    return jsonResponse({
      page: 1,
      page_count: 1,
      workouts: [
        {
          id: "workout-hevy-1",
          title: "Push day",
          routine_id: null,
          start_time: "2026-12-10T18:00:00Z",
          end_time: "2026-12-10T19:00:00Z",
          updated_at: "2026-12-10T19:00:00Z",
          exercises: [
            {
              index: 0,
              title: "Barbell Bench Press",
              exercise_template_id: "template-bench-1",
              sets: [
                { index: 0, type: "normal", weight_kg: 80, reps: 8, rpe: 8 },
                { index: 1, type: "normal", weight_kg: 80, reps: 7, rpe: 9 },
              ],
            },
          ],
        },
      ],
    });
  }
  throw new Error(`Unexpected synthetic Hevy path: ${url.pathname}`);
}

async function seedConnection(db: Awaited<ReturnType<typeof createTestDb>>["db"], userId: string) {
  process.env.HEVY_CREDENTIAL_ENCRYPTION_KEY = "synthetic-hevy-encryption-key-for-tests";
  const id = randomUUID();
  await db.insert(hevyConnections).values({
    id,
    userId,
    authType: "api_key",
    encryptedCredentials: sealHevyCredentials(
      { kind: "api_key", apiKey: "synthetic-only-hevy-key" },
      "synthetic-hevy-encryption-key-for-tests",
    ),
    hevyUserId: `provider-${id}`,
    hevyUsername: "synthetic_lifter",
    syncPhase: "exercise_templates",
    syncPage: 1,
  });
  return id;
}

async function syncToCompletion(
  db: Awaited<ReturnType<typeof createTestDb>>["db"],
  userId: string,
  now: Date,
) {
  let final: Awaited<ReturnType<typeof runHevySyncStep>> | null = null;
  for (let step = 0; step < 20; step += 1) {
    final = await runHevySyncStep(db, userId, "America/Los_Angeles", now);
    if (final.complete || final.busy) return final;
  }
  throw new Error("Synthetic sync did not finish in 20 pages.");
}

describe("Hevy read-only synchronization", () => {
  it("imports paginated provider data idempotently and preserves RepLab context on updates", async () => {
    const handle = await createTestDb();
    try {
      const user = await createTestUser(handle, "hevy-sync@example.test");
      const connectionId = await seedConnection(handle.db, user.id);
      vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => syntheticHevyFetch(input)));
      const now = new Date("2026-12-21T12:00:00.000Z");

      const initial = await syncToCompletion(handle.db, user.id, now);
      expect(initial.complete).toBe(true);
      expect(initial.counts).toMatchObject({
        workout: 1,
        exercise_template: 1,
        routine: 0,
        body_measurement: 1,
      });

      const [imported] = await handle.db
        .select()
        .from(workouts)
        .where(
          and(
            eq(workouts.userId, user.id),
            eq(workouts.sourceIntegrationId, connectionId),
          ),
        );
      expect(imported?.id).toMatch(/^[0-9a-f-]{36}$/i);
      expect(imported?.title).toBe("Push day");
      expect(imported?.timezone).toBe("America/Los_Angeles");

      const contextId = randomUUID();
      await handle.db.insert(checkIns).values({
        id: contextId,
        userId: user.id,
        workoutId: imported!.id,
        stress: 3,
        notes: "Synthetic RepLab context that Hevy does not own",
      });

      const fetcher = vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        if (url.pathname === "/v1/workouts/events") {
          return jsonResponse({
            page: 1,
            page_count: 1,
            events: [
              {
                type: "updated",
                workout: {
                  id: "workout-hevy-1",
                  title: "Push day updated in Hevy",
                  routine_id: null,
                  start_time: "2026-12-10T18:00:00Z",
                  end_time: "2026-12-10T19:05:00Z",
                  updated_at: "2026-12-21T11:59:00Z",
                  exercises: [
                    {
                      index: 0,
                      title: "Barbell Bench Press",
                      exercise_template_id: "template-bench-1",
                      sets: [{ index: 0, type: "normal", weight_kg: 82.5, reps: 8, rpe: 8.5 }],
                    },
                  ],
                },
              },
            ],
          });
        }
        return syntheticHevyFetch(input);
      });
      vi.stubGlobal("fetch", fetcher);

      const incremental = await syncToCompletion(
        handle.db,
        user.id,
        new Date("2026-12-21T13:00:00.000Z"),
      );
      expect(incremental.complete).toBe(true);

      const [updatedWorkout] = await handle.db
        .select()
        .from(workouts)
        .where(eq(workouts.id, imported!.id));
      expect(updatedWorkout?.title).toBe("Push day updated in Hevy");
      const [savedContext] = await handle.db
        .select()
        .from(checkIns)
        .where(eq(checkIns.workoutId, imported!.id));
      expect(savedContext).toMatchObject({
        stress: 3,
        notes: "Synthetic RepLab context that Hevy does not own",
      });
      expect(await handle.db.select().from(hevyBodyMeasurements)).toHaveLength(1);
      expect(fetcher.mock.calls.some(([input]) => new URL(String(input)).pathname === "/v1/workouts/events")).toBe(true);
    } finally {
      await handle.close();
    }
  });

  it("treats a provider deletion as local imported-data deletion while preserving the RepLab check-in", async () => {
    const handle = await createTestDb();
    try {
      const user = await createTestUser(handle, "hevy-delete@example.test");
      const connectionId = await seedConnection(handle.db, user.id);
      const workoutId = randomUUID();
      await handle.db.insert(workouts).values({
        id: workoutId,
        userId: user.id,
        title: "Imported synthetic session",
        status: "completed",
        timezone: "UTC",
        sourceIntegrationId: connectionId,
        sourceExternalId: "provider-workout-deleted",
      });
      const localWorkoutId = randomUUID();
      const importedExerciseId = randomUUID();
      await handle.db.insert(exercises).values({
        id: importedExerciseId,
        ownerId: user.id,
        name: "Synthetic imported movement",
        metric: "load",
        convention: null,
        sourceIntegrationId: connectionId,
        sourceExternalId: "provider-template-kept",
      });
      await handle.db.insert(workouts).values({
        id: localWorkoutId,
        userId: user.id,
        title: "RepLab-owned session",
        status: "completed",
        timezone: "UTC",
      });
      await handle.db.insert(workoutExercises).values({
        id: randomUUID(),
        workoutId: localWorkoutId,
        exerciseId: importedExerciseId,
        loggedPosition: 0,
        snapshot: {
          name: "Synthetic imported movement",
          equipment: "",
          metric: "load",
          convention: null,
        },
      });
      await handle.db.insert(checkIns).values({
        id: randomUUID(),
        userId: user.id,
        workoutId,
        energy: 4,
        notes: "Keep my context",
      });

      const deleted = await deleteHevyConnection(handle.db, user.id, true);
      expect(deleted).toBe(true);
      expect(await handle.db.select().from(workouts)).toMatchObject([
        { id: localWorkoutId, sourceIntegrationId: null },
      ]);
      const [context] = await handle.db.select().from(checkIns);
      expect(context).toMatchObject({ workoutId: null, energy: 4, notes: "Keep my context" });
      const [retainedExercise] = await handle.db
        .select()
        .from(exercises)
        .where(eq(exercises.id, importedExerciseId));
      expect(retainedExercise).toMatchObject({
        sourceIntegrationId: null,
        sourceExternalId: null,
      });
      expect(await handle.db.select().from(hevyConnections)).toHaveLength(0);
    } finally {
      await handle.close();
    }
  });

  it("keeps detached measurements and imported workout copies when disconnecting without deletion", async () => {
    const handle = await createTestDb();
    try {
      const user = await createTestUser(handle, "hevy-keep@example.test");
      const connectionId = await seedConnection(handle.db, user.id);
      const workoutId = randomUUID();
      await handle.db.insert(workouts).values({
        id: workoutId,
        userId: user.id,
        title: "Saved synthetic Hevy session",
        status: "completed",
        timezone: "UTC",
        sourceIntegrationId: connectionId,
        sourceExternalId: "provider-workout-kept",
      });
      await handle.db.insert(hevyBodyMeasurements).values({
        id: randomUUID(),
        userId: user.id,
        connectionId,
        externalId: "2026-12-11",
        date: "2026-12-11",
        measurements: { weight_kg: 81.2 },
      });

      expect(await deleteHevyConnection(handle.db, user.id, false)).toBe(true);
      const [savedWorkout] = await handle.db.select().from(workouts).where(eq(workouts.id, workoutId));
      expect(savedWorkout).toMatchObject({
        title: "Saved synthetic Hevy session",
        sourceIntegrationId: null,
        sourceExternalId: "provider-workout-kept",
      });
      const [measurement] = await handle.db.select().from(hevyBodyMeasurements);
      expect(measurement).toMatchObject({
        userId: user.id,
        connectionId: null,
        externalId: "2026-12-11",
        measurements: { weight_kg: 81.2 },
      });
      expect(await handle.db.select().from(hevyConnections)).toHaveLength(0);
    } finally {
      await handle.close();
    }
  });

  it("prevents concurrent sync workers from applying the same page", async () => {
    const handle = await createTestDb();
    try {
      const user = await createTestUser(handle, "hevy-lease@example.test");
      const connectionId = await seedConnection(handle.db, user.id);
      await handle.db
        .update(hevyConnections)
        .set({ syncLeaseUntil: new Date("2026-12-21T13:00:00.000Z") })
        .where(eq(hevyConnections.id, connectionId));
      const fetcher = vi.fn(async () => jsonResponse({ page: 1, page_count: 0, exercise_templates: [] }));
      vi.stubGlobal("fetch", fetcher);

      const result = await runHevySyncStep(
        handle.db,
        user.id,
        "UTC",
        new Date("2026-12-21T12:00:00.000Z"),
      );
      expect(result.busy).toBe(true);
      expect(fetcher).not.toHaveBeenCalled();
    } finally {
      await handle.close();
    }
  });
});

describe("Hevy webhook authentication", () => {
  it("accepts only a valid HMAC signature over the exact raw body", () => {
    const secret = "synthetic-oauth-client-secret";
    const body = Buffer.from('{"user_id":"hevy-user-123","event":"workout_saved"}');
    const signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
    expect(verifyHevyWebhookSignature(body, signature, secret)).toBe(true);
    expect(verifyHevyWebhookSignature(body, signature, `${secret}-wrong`)).toBe(false);
    expect(verifyHevyWebhookSignature(Buffer.from(`${body} `), signature, secret)).toBe(false);
    expect(hevyWebhookUserId(body)).toBe("hevy-user-123");
  });
});
