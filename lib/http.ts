import { NextResponse } from "next/server";
import type { WorkoutMutationResult } from "@/lib/workouts/service";

/** Rejects cross-site state-changing requests when the browser sends an Origin header. */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

export function noStoreJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export function workoutResultResponse(result: WorkoutMutationResult) {
  if (result.ok) {
    return noStoreJson({ ok: true, workout: result.workout, version: result.workout.version });
  }
  switch (result.code) {
    case "validation":
      return noStoreJson({ ok: false, code: result.code, error: result.error }, 400);
    case "not_found":
      return noStoreJson({ ok: false, code: result.code, error: result.error }, 404);
    case "conflict":
    case "not_active":
      return noStoreJson(
        { ok: false, code: result.code, error: result.error, workout: result.workout },
        409,
      );
  }
}
