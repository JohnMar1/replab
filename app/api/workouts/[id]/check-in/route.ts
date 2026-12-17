import { getOptionalUser } from "@/lib/auth/session";
import { deleteWorkoutCheckIn, getWorkoutCheckIn, upsertWorkoutCheckIn } from "@/lib/context/check-ins";
import { getDb } from "@/lib/db";
import { isSameOrigin, noStoreJson } from "@/lib/http";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, { params }: RouteContext) {
  const user = await getOptionalUser();
  if (!user) return noStoreJson({ error: "Sign in to continue." }, 401);
  if (!isSameOrigin(request)) return noStoreJson({ error: "Invalid origin." }, 403);

  const { id } = await params;
  const checkIn = await getWorkoutCheckIn(getDb(), user.id, id);
  return noStoreJson({ ok: true, checkIn });
}

export async function PUT(request: Request, { params }: RouteContext) {
  const user = await getOptionalUser();
  if (!user) return noStoreJson({ error: "Sign in to continue." }, 401);
  if (!isSameOrigin(request)) return noStoreJson({ error: "Invalid origin." }, 403);

  const { id } = await params;
  const body = await request.json().catch(() => null);
  if (body === null || typeof body !== "object") {
    return noStoreJson({ ok: false, error: "Invalid request body." }, 400);
  }

  const result = await upsertWorkoutCheckIn(getDb(), user.id, id, body);
  if (!result.ok) {
    return noStoreJson(
      { ok: false, code: result.code, error: result.error },
      result.code === "not_found" ? 404 : 400,
    );
  }
  return noStoreJson({ ok: true, checkIn: result.checkIn });
}

export async function DELETE(request: Request, { params }: RouteContext) {
  const user = await getOptionalUser();
  if (!user) return noStoreJson({ error: "Sign in to continue." }, 401);
  if (!isSameOrigin(request)) return noStoreJson({ error: "Invalid origin." }, 403);

  const { id } = await params;
  const deleted = await deleteWorkoutCheckIn(getDb(), user.id, id);
  return noStoreJson({ ok: true, deleted });
}
