import { getOptionalUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { noStoreJson } from "@/lib/http";
import { getHevyConnectionSummary } from "@/lib/integrations/hevy/sync";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getOptionalUser();
  if (!user) return noStoreJson({ error: "Sign in to continue." }, 401);
  const connection = await getHevyConnectionSummary(getDb(), user.id);
  return noStoreJson({ ok: true, connection });
}
