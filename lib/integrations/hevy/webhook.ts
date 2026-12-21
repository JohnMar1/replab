import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyHevyWebhookSignature(
  rawBody: Uint8Array,
  header: string | null,
  clientSecret: string,
): boolean {
  if (!header || !/^sha256=[a-f\d]{64}$/i.test(header)) return false;
  const provided = Buffer.from(header.slice("sha256=".length), "hex");
  const expected = createHmac("sha256", clientSecret).update(rawBody).digest();
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

export function hevyWebhookUserId(rawBody: Uint8Array): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(rawBody).toString("utf8"));
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const root = parsed as Record<string, unknown>;
  const data =
    root.data !== null && typeof root.data === "object" && !Array.isArray(root.data)
      ? (root.data as Record<string, unknown>)
      : root;
  const nestedUser =
    data.user !== null && typeof data.user === "object" && !Array.isArray(data.user)
      ? (data.user as Record<string, unknown>)
      : null;
  const id = data.user_id ?? data.userId ?? nestedUser?.id;
  return typeof id === "string" && id.length > 0 && id.length <= 200 ? id : null;
}
