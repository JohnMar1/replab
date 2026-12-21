import { getOptionalUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { isSameOrigin, noStoreJson } from "@/lib/http";
import { saveHevyConnection } from "@/lib/integrations/hevy/connections";
import { getHevyUserInfo } from "@/lib/integrations/hevy/client";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const user = await getOptionalUser();
  if (!user) return noStoreJson({ error: "Sign in to continue." }, 401);
  if (!isSameOrigin(request)) return noStoreJson({ error: "Invalid origin." }, 403);

  const body: unknown = await request.json().catch(() => null);
  if (
    body === null ||
    typeof body !== "object" ||
    !("apiKey" in body) ||
    typeof body.apiKey !== "string"
  ) {
    return noStoreJson({ error: "Enter a valid Hevy API key." }, 400);
  }
  const apiKey = body.apiKey.trim();
  if (apiKey.length < 16 || apiKey.length > 512 || /[\u0000-\u001f\u007f]/.test(apiKey)) {
    return noStoreJson({ error: "Enter a valid Hevy API key." }, 400);
  }

  try {
    const credentials = { kind: "api_key" as const, apiKey };
    const account = await getHevyUserInfo(credentials);
    const result = await saveHevyConnection(getDb(), user.id, "api_key", credentials, account);
    if (!result.ok) return noStoreJson({ error: result.error }, 409);
    return noStoreJson({ ok: true, message: "Hevy connected. Your first sync is ready to start." });
  } catch (error) {
    const rawMessage = error instanceof Error ? error.message : "";
    const message = rawMessage.includes("hevy_connections_hevy_user_unique")
      ? "This Hevy account is already linked to another RepLab account."
      : rawMessage.includes("HEVY_CREDENTIAL_ENCRYPTION_KEY")
        ? "Hevy connections are not configured safely on this server yet."
        : "Hevy could not verify that API key. Check it in Hevy and try again.";
    return noStoreJson({ error: message }, 400);
  }
}
