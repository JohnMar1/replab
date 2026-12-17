import { getOptionalUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { getExperimentResults } from "@/lib/experiments/service";
import { noStoreJson } from "@/lib/http";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, { params }: RouteContext) {
  const user = await getOptionalUser();
  if (!user) return noStoreJson({ error: "Sign in to continue." }, 401);

  const { id } = await params;
  const results = await getExperimentResults(getDb(), user.id, id);
  if (!results) return noStoreJson({ ok: false, error: "Experiment not found." }, 404);
  return noStoreJson({ ok: true, ...results });
}
