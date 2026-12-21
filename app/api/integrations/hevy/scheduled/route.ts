import { timingSafeEqual } from "node:crypto";
import { getDb } from "@/lib/db";
import { runDueHevySyncSteps } from "@/lib/integrations/hevy/sync";

export const dynamic = "force-dynamic";

function authorized(request: Request, secret: string): boolean {
  const header = request.headers.get("Authorization");
  if (!header?.startsWith("Bearer ")) return false;
  const provided = Buffer.from(header.slice(7));
  const expected = Buffer.from(secret);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

export async function POST(request: Request) {
  const secret = process.env.HEVY_SYNC_CRON_SECRET?.trim();
  if (!secret || secret.length < 32) {
    return new Response("Scheduled sync is not configured.", {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
  if (!authorized(request, secret)) {
    return new Response("Unauthorized.", {
      status: 401,
      headers: { "Cache-Control": "no-store" },
    });
  }
  const result = await runDueHevySyncSteps(getDb());
  return Response.json(result, {
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}
