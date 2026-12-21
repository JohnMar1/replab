import { cookies } from "next/headers";
import { getOptionalUser } from "@/lib/auth/session";
import { exchangeHevyAuthorizationCode, getHevyUserInfo } from "@/lib/integrations/hevy/client";
import { saveHevyConnection } from "@/lib/integrations/hevy/connections";
import { hevyOAuthConfig, statesMatch } from "@/lib/integrations/hevy/credentials";
import { getDb } from "@/lib/db";
import type { HevyTokenResponse } from "@/lib/integrations/hevy/types";

export const dynamic = "force-dynamic";

const STATE_COOKIE = "replab_hevy_oauth_state";

function redirectToIntegrations(redirectUri: string, result: string, clearCookie: boolean): Response {
  const callbackUrl = new URL(redirectUri);
  const location = new URL("/integrations", callbackUrl);
  location.searchParams.set("hevy", result);
  const headers = new Headers({
    Location: location.toString(),
    "Cache-Control": "no-store",
  });
  if (clearCookie) {
    const secure = callbackUrl.protocol === "https:";
    headers.append(
      "Set-Cookie",
      `${STATE_COOKIE}=; Path=/api/integrations/hevy/oauth/callback; Max-Age=0; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`,
    );
  }
  return new Response(null, { status: 303, headers });
}

function oauthCredentials(tokens: HevyTokenResponse) {
  return {
    kind: "oauth" as const,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: Date.now() + tokens.expires_in * 1000,
  };
}

export async function GET(request: Request) {
  const config = hevyOAuthConfig();
  const currentUser = await getOptionalUser();
  const url = new URL(request.url);
  const receivedState = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code");
  const cookieStore = await cookies();
  const cookieValue = cookieStore.get(STATE_COOKIE)?.value;
  let statePayload: { state: string; userId: string } | null = null;
  try {
    if (cookieValue) {
      const parsed: unknown = JSON.parse(Buffer.from(cookieValue, "base64url").toString("utf8"));
      if (
        parsed !== null &&
        typeof parsed === "object" &&
        "state" in parsed &&
        "userId" in parsed &&
        typeof parsed.state === "string" &&
        typeof parsed.userId === "string"
      ) {
        statePayload = { state: parsed.state, userId: parsed.userId };
      }
    }
  } catch {
    statePayload = null;
  }

  const stateValid =
    statePayload !== null &&
    currentUser !== null &&
    currentUser.id === statePayload.userId &&
    statesMatch(statePayload.state, receivedState);
  if (!stateValid || !config.enabled || !config.clientId || !config.clientSecret) {
    return redirectToIntegrations(config.redirectUri, "oauth-error", true);
  }
  if (url.searchParams.has("error") || !code) {
    return redirectToIntegrations(config.redirectUri, "oauth-denied", true);
  }

  try {
    const tokens = await exchangeHevyAuthorizationCode(
      code,
      { clientId: config.clientId, clientSecret: config.clientSecret },
      config.redirectUri,
    );
    const credentials = oauthCredentials(tokens);
    const account = await getHevyUserInfo(credentials);
    const result = await saveHevyConnection(
      getDb(),
      currentUser.id,
      "oauth",
      credentials,
      account,
    );
    return redirectToIntegrations(config.redirectUri, result.ok ? "connected" : "oauth-error", true);
  } catch {
    // Never include provider response bodies, code, client secret, or tokens in a
    // redirect, rendered error, or log.
    return redirectToIntegrations(config.redirectUri, "oauth-error", true);
  }
}
