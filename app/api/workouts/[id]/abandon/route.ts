import { getOptionalUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { isSameOrigin, noStoreJson, workoutResultResponse } from "@/lib/http";
import { abandonWorkout } from "@/lib/workouts/service";

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getOptionalUser();
  if (!user) return noStoreJson({ error: "Sign in to continue." }, 401);
  if (!isSameOrigin(request)) return noStoreJson({ error: "Invalid origin." }, 403);

  const { id } = await params;
  const body = await request.json().catch(() => null);
  if (body === null || typeof body !== "object") {
    return noStoreJson({ ok: false, code: "validation", error: "Invalid request body." }, 400);
  }
  const version = (body as { version?: unknown }).version;
  if (typeof version !== "number") {
    return noStoreJson({ ok: false, code: "validation", error: "Invalid workout version." }, 400);
  }

  const result = await abandonWorkout(getDb(), user.id, id, version);
  return workoutResultResponse(result);
}
