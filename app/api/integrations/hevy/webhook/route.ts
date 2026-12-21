import { hevyOAuthConfig } from "@/lib/integrations/hevy/credentials";
import { requestHevySyncByProviderUser } from "@/lib/integrations/hevy/sync";
import { hevyWebhookUserId, verifyHevyWebhookSignature } from "@/lib/integrations/hevy/webhook";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

async function readBoundedBody(request: Request, maxBytes: number): Promise<Uint8Array | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export async function POST(request: Request) {
  const config = hevyOAuthConfig();
  if (!config.enabled || !config.clientSecret) {
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const signature = request.headers.get("Hevy-Signature");
  const rawBody = await readBoundedBody(request, 64 * 1024);
  if (!rawBody) {
    return new Response(null, { status: 413, headers: { "Cache-Control": "no-store" } });
  }
  if (!verifyHevyWebhookSignature(rawBody, signature, config.clientSecret)) {
    return new Response(null, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  const hevyUserId = hevyWebhookUserId(rawBody);
  if (hevyUserId) {
    await requestHevySyncByProviderUser(getDb(), hevyUserId).catch(() => false);
  }
  // The webhook only schedules work. A separate protected worker imports pages so
  // Hevy receives a quick response and duplicate deliveries remain harmless.
  return new Response(null, { status: 200, headers: { "Cache-Control": "no-store" } });
}
