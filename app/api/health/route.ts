import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Lightweight liveness/readiness probe for container and proxy health checks. */
export async function GET() {
  try {
    await getDb().execute(sql`select 1`);
    return Response.json(
      { ok: true, service: "replab" },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      { ok: false, service: "replab" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
