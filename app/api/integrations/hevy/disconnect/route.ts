import { getOptionalUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { isSameOrigin, noStoreJson } from "@/lib/http";
import { deleteHevyConnection } from "@/lib/integrations/hevy/sync";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const user = await getOptionalUser();
  if (!user) return noStoreJson({ error: "Sign in to continue." }, 401);
  if (!isSameOrigin(request)) return noStoreJson({ error: "Invalid origin." }, 403);
  const body: unknown = await request.json().catch(() => null);
  if (
    body === null ||
    typeof body !== "object" ||
    !("deleteImportedData" in body) ||
    typeof body.deleteImportedData !== "boolean"
  ) {
    return noStoreJson({ error: "Choose whether to delete imported Hevy data." }, 400);
  }
  try {
    const disconnected = await deleteHevyConnection(getDb(), user.id, body.deleteImportedData);
    if (!disconnected) return noStoreJson({ error: "No Hevy connection was found." }, 404);
    return noStoreJson({ ok: true });
  } catch {
    return noStoreJson(
      { error: "RepLab could not safely disconnect Hevy. No changes were made; try again." },
      500,
    );
  }
}
