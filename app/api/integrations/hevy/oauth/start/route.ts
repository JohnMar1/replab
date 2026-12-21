import { getOptionalUser } from "@/lib/auth/session";
import { hevyOAuthConfig, newOAuthState } from "@/lib/integrations/hevy/credentials";

export const dynamic = "force-dynamic";

const STATE_COOKIE = "replab_hevy_oauth_state";

export async function GET(request: Request) {
  const user = await getOptionalUser();
  const config = hevyOAuthConfig();
  if (!user) {
    const location = new URL("/sign-in?next=%2Fintegrations", request.url);
    return new Response(null, {
      status: 303,
      headers: { Location: location.toString(), "Cache-Control": "no-store" },
    });
  }
  if (!config.enabled || !config.clientId) {
    return Response.redirect(new URL("/integrations?hevy=oauth-unavailable", config.redirectUri), 303);
  }

  const state = newOAuthState();
  const payload = Buffer.from(JSON.stringify({ state, userId: user.id })).toString("base64url");
  const secure = new URL(config.redirectUri).protocol === "https:";
  const location = new URL("https://hevy.com/oauth/authorize");
  location.searchParams.set("response_type", "code");
  location.searchParams.set("client_id", config.clientId);
  location.searchParams.set("redirect_uri", config.redirectUri);
  location.searchParams.set(
    "scope",
    "read-workout read-routine read-exercise read-body-measurement",
  );
  location.searchParams.set("state", state);

  return new Response(null, {
    status: 303,
    headers: {
      Location: location.toString(),
      "Cache-Control": "no-store",
      "Set-Cookie": `${STATE_COOKIE}=${payload}; Path=/api/integrations/hevy/oauth/callback; Max-Age=600; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`,
    },
  });
}
