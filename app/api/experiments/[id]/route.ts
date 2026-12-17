import { getOptionalUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import {
  deleteExperiment,
  getExperimentDetailView,
  setExperimentArchived,
  updateExperiment,
} from "@/lib/experiments/service";
import { isSameOrigin, noStoreJson } from "@/lib/http";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, { params }: RouteContext) {
  const user = await getOptionalUser();
  if (!user) return noStoreJson({ error: "Sign in to continue." }, 401);

  const { id } = await params;
  const experiment = await getExperimentDetailView(getDb(), user.id, id);
  if (!experiment) return noStoreJson({ ok: false, error: "Experiment not found." }, 404);
  return noStoreJson({ ok: true, experiment });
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

  const db = getDb();
  const action = (body as { action?: unknown }).action;
  if (action === "archive" || action === "unarchive") {
    const archived = action === "archive";
    const updated = await setExperimentArchived(db, user.id, id, archived);
    if (!updated) return noStoreJson({ ok: false, code: "not_found", error: "Experiment not found." }, 404);
    const experiment = await getExperimentDetailView(db, user.id, id);
    return noStoreJson({ ok: true, experiment });
  }

  const result = await updateExperiment(db, user.id, id, body);
  if (!result.ok) {
    return noStoreJson(
      { ok: false, code: result.code, error: result.error },
      result.code === "not_found" ? 404 : 400,
    );
  }
  const experiment = await getExperimentDetailView(db, user.id, id);
  return noStoreJson({ ok: true, experiment, version: result.version });
}

export async function DELETE(request: Request, { params }: RouteContext) {
  const user = await getOptionalUser();
  if (!user) return noStoreJson({ error: "Sign in to continue." }, 401);
  if (!isSameOrigin(request)) return noStoreJson({ error: "Invalid origin." }, 403);

  const { id } = await params;
  const deleted = await deleteExperiment(getDb(), user.id, id);
  if (!deleted) return noStoreJson({ ok: false, code: "not_found", error: "Experiment not found." }, 404);
  return noStoreJson({ ok: true, deleted: true });
}
