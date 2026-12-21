import { getOptionalUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { isSameOrigin, noStoreJson } from "@/lib/http";
import {
  recordHevySyncError,
  requestHevySync,
  runHevySyncStep,
} from "@/lib/integrations/hevy/sync";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const user = await getOptionalUser();
  if (!user) return noStoreJson({ error: "Sign in to continue." }, 401);
  if (!isSameOrigin(request)) return noStoreJson({ error: "Invalid origin." }, 403);
  const db = getDb();
  const requested = await requestHevySync(db, user.id);
  if (!requested) return noStoreJson({ error: "Connect a Hevy account before syncing." }, 404);

  try {
    const result = await runHevySyncStep(db, user.id, user.timezone);
    return noStoreJson({ ok: true, ...result });
  } catch (error) {
    await recordHevySyncError(db, user.id, error).catch(() => null);
    return noStoreJson(
      {
        ok: false,
        error:
          error instanceof Error &&
          (error.message.includes("Connect a Hevy account") ||
            error.message.includes("OAuth configuration"))
            ? error.message
            : "Sync paused because Hevy or an imported record could not be processed. Check the connection and try again.",
      },
      502,
    );
  }
}
