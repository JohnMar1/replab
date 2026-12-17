import { getOptionalUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { createExperiment, listExperimentSummaries } from "@/lib/experiments/service";
import { isSameOrigin, noStoreJson } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getOptionalUser();
  if (!user) return noStoreJson({ error: "Sign in to continue." }, 401);

  const result = await listExperimentSummaries(getDb(), user.id);
  return noStoreJson({ ok: true, ...result });
}

export async function POST(request: Request) {
  const user = await getOptionalUser();
  if (!user) return noStoreJson({ error: "Sign in to continue." }, 401);
  if (!isSameOrigin(request)) return noStoreJson({ error: "Invalid origin." }, 403);

  const body = await request.json().catch(() => null);
  if (body === null || typeof body !== "object") {
    return noStoreJson({ ok: false, code: "validation", error: "Invalid request body." }, 400);
  }

  const result = await createExperiment(getDb(), user.id, body);
  if (!result.ok) {
    return noStoreJson(
      { ok: false, code: result.code, error: result.error },
      result.code === "not_found" ? 404 : 400,
    );
  }
  return noStoreJson(
    { ok: true, experimentId: result.experimentId, version: result.version },
    201,
  );
}
