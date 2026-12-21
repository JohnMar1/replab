import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { DEVELOPMENT_AUTH_SECRET } from "@/lib/env";
import type { HevyCredentials } from "./types";

const VERSION = "v1";
const SALT = Buffer.from("replab-hevy-credentials", "utf8");
const INFO = Buffer.from("aes-256-gcm", "utf8");

function encryptionKey(secret?: string): Buffer {
  const configured = secret?.trim() || process.env.HEVY_CREDENTIAL_ENCRYPTION_KEY?.trim();
  if (configured && configured.length < 32) {
    throw new Error("HEVY_CREDENTIAL_ENCRYPTION_KEY must be at least 32 characters long.");
  }
  if (!configured && process.env.NODE_ENV === "production") {
    throw new Error(
      "Encrypted integration credentials require HEVY_CREDENTIAL_ENCRYPTION_KEY.",
    );
  }
  const source = configured || DEVELOPMENT_AUTH_SECRET;
  return Buffer.from(hkdfSync("sha256", source, SALT, INFO, 32));
}

/** Encrypts integration credentials using an AEAD envelope with a derived key. */
export function sealHevyCredentials(
  credentials: HevyCredentials,
  secret?: string,
): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(secret), iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(credentials), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(".");
}

/** Opens a credential envelope and rejects unknown versions or malformed data. */
export function openHevyCredentials(
  envelope: string,
  secret?: string,
): HevyCredentials {
  const [version, ivText, tagText, ciphertextText, extra] = envelope.split(".");
  if (
    version !== VERSION ||
    !ivText ||
    !tagText ||
    !ciphertextText ||
    extra !== undefined
  ) {
    throw new Error("Stored Hevy credentials are invalid or use an unsupported version.");
  }
  const iv = Buffer.from(ivText, "base64url");
  const tag = Buffer.from(tagText, "base64url");
  if (iv.length !== 12 || tag.length !== 16) {
    throw new Error("Stored Hevy credentials are invalid.");
  }
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(secret), iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(ciphertextText, "base64url")),
    decipher.final(),
  ]).toString("utf8");
  const parsed: unknown = JSON.parse(plaintext);
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Stored Hevy credentials are invalid.");
  }
  const credentials = parsed as Record<string, unknown>;
  if (credentials.kind === "api_key" && typeof credentials.apiKey === "string" && credentials.apiKey) {
    return { kind: "api_key", apiKey: credentials.apiKey };
  }
  if (
    credentials.kind === "oauth" &&
    typeof credentials.accessToken === "string" &&
    typeof credentials.refreshToken === "string" &&
    typeof credentials.expiresAt === "number" &&
    Number.isFinite(credentials.expiresAt)
  ) {
    return {
      kind: "oauth",
      accessToken: credentials.accessToken,
      refreshToken: credentials.refreshToken,
      expiresAt: credentials.expiresAt,
    };
  }
  throw new Error("Stored Hevy credentials are invalid.");
}

export function hevyOAuthConfig(): {
  enabled: boolean;
  clientId: string | null;
  clientSecret: string | null;
  redirectUri: string;
} {
  const origin = process.env.BETTER_AUTH_URL?.trim() || "http://localhost:3000";
  const clientId = process.env.HEVY_CLIENT_ID?.trim() || null;
  const clientSecret = process.env.HEVY_CLIENT_SECRET?.trim() || null;
  const redirectUri = new URL(
    "/api/integrations/hevy/oauth/callback",
    origin,
  ).toString();
  return {
    enabled:
      process.env.HEVY_OAUTH_APPROVED === "true" &&
      clientId !== null &&
      clientSecret !== null,
    clientId,
    clientSecret,
    redirectUri,
  };
}

export function newOAuthState(): string {
  return randomBytes(32).toString("base64url");
}

export function statesMatch(expected: string, received: string): boolean {
  // State is high-entropy and public in the redirect; use constant-time comparison
  // after rejecting length mismatches.
  if (expected.length !== received.length || expected.length < 32) return false;
  const left = Buffer.from(expected, "utf8");
  const right = Buffer.from(received, "utf8");
  return timingSafeEqual(left, right);
}
