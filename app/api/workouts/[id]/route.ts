import { getOptionalUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { isSameOrigin, noStoreJson, workoutResultResponse } from "@/lib/http";
import { deleteWorkout, getWorkoutDetail, syncWorkout } from "@/lib/workouts/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, { params }: RouteContext) {
  const user = await getOptionalUser();
  if (!user) return noStoreJson({ error: "Sign in to continue." }, 401);
  if (!isSameOrigin(request)) return noStoreJson({ error: "Invalid origin." }, 403);

  const { id } = await params;
  const workout = await getWorkoutDetail(getDb(), user.id, id);
  if (!workout) return noStoreJson({ error: "Workout not found." }, 404);
  return noStoreJson({ ok: true, workout, version: workout.version });
}

export async function PATCH(request: Request, { params }: RouteContext) {
  const user = await getOptionalUser();
  if (!user) return noStoreJson({ error: "Sign in to continue." }, 401);
  if (!isSameOrigin(request)) return noStoreJson({ error: "Invalid origin." }, 403);

  const { id } = await params;
  const body = await request.json().catch(() => null);
  if (body === null || typeof body !== "object") {
    return noStoreJson({ ok: false, code: "validation", error: "Invalid request body." }, 400);
  }

  const result = await syncWorkout(getDb(), user.id, id, body);
  return workoutResultResponse(result);
}

export async function DELETE(request: Request, { params }: RouteContext) {
  const user = await getOptionalUser();
  if (!user) return noStoreJson({ error: "Sign in to continue." }, 401);
  if (!isSameOrigin(request)) return noStoreJson({ error: "Invalid origin." }, 403);

  const { id } = await params;
  const deleted = await deleteWorkout(getDb(), user.id, id);
  if (!deleted) return noStoreJson({ ok: false, error: "Workout not found." }, 404);
  return noStoreJson({ ok: true, deleted: true });
}
