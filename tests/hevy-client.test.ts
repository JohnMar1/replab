import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getHevyPage,
  getHevyUserInfo,
  HevyApiError,
  refreshHevyToken,
} from "@/lib/integrations/hevy/client";
import {
  hevyOAuthConfig,
  openHevyCredentials,
  sealHevyCredentials,
  statesMatch,
} from "@/lib/integrations/hevy/credentials";

const originalEnv = {
  BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
  HEVY_CLIENT_ID: process.env.HEVY_CLIENT_ID,
  HEVY_CLIENT_SECRET: process.env.HEVY_CLIENT_SECRET,
  HEVY_OAUTH_APPROVED: process.env.HEVY_OAUTH_APPROVED,
};

afterEach(() => {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  vi.restoreAllMocks();
});

describe("Hevy credential protection", () => {
  it("encrypts secrets at rest and decrypts only with the same application secret", () => {
    const secret = "test-only-encryption-secret-with-more-than-32-bytes";
    const key = "synthetic-hevy-api-key-that-must-not-leak";
    const envelope = sealHevyCredentials({ kind: "api_key", apiKey: key }, secret);

    expect(envelope).not.toContain(key);
    expect(openHevyCredentials(envelope, secret)).toEqual({ kind: "api_key", apiKey: key });
    expect(() => openHevyCredentials(envelope, `${secret}-wrong`)).toThrow();
  });

  it("rejects malformed or tampered credential envelopes", () => {
    const envelope = sealHevyCredentials(
      { kind: "oauth", accessToken: "access-secret", refreshToken: "refresh-secret", expiresAt: 123 },
      "test-only-encryption-secret-with-more-than-32-bytes",
    );
    const [version, iv, tag, ciphertext] = envelope.split(".");
    const tampered = `${version}.${iv}.${tag}.${ciphertext.slice(0, -2)}AA`;
    expect(() => openHevyCredentials(tampered, "test-only-encryption-secret-with-more-than-32-bytes")).toThrow();
    expect(() => openHevyCredentials("v0.invalid.invalid.invalid", "secret")).toThrow();
  });

  it("keeps OAuth disabled until app credentials and explicit approval are present", () => {
    process.env.BETTER_AUTH_URL = "https://replab.example.test";
    process.env.HEVY_CLIENT_ID = "client-id";
    process.env.HEVY_CLIENT_SECRET = "client-secret";
    process.env.HEVY_OAUTH_APPROVED = "false";
    expect(hevyOAuthConfig().enabled).toBe(false);
    process.env.HEVY_OAUTH_APPROVED = "true";
    expect(hevyOAuthConfig()).toMatchObject({
      enabled: true,
      redirectUri: "https://replab.example.test/api/integrations/hevy/oauth/callback",
    });
  });

  it("compares OAuth state values without accepting different or truncated values", () => {
    const state = "a".repeat(43);
    expect(statesMatch(state, state)).toBe(true);
    expect(statesMatch(state, `${state.slice(0, -1)}b`)).toBe(false);
    expect(statesMatch("short", "short")).toBe(false);
  });
});

describe("Hevy read-only API client", () => {
  it("validates the personal key through the documented account endpoint", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ data: { id: "hevy-user-1", username: "synthetic_lifter" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const info = await getHevyUserInfo({ kind: "api_key", apiKey: "synthetic-key" }, fetcher);

    expect(info).toEqual({ id: "hevy-user-1", username: "synthetic_lifter", profilePicture: null });
    const [url, options] = fetcher.mock.calls[0] ?? [];
    expect(String(url)).toContain("/v1/user/info");
    expect((options?.headers as Headers).get("api-key")).toBe("synthetic-key");
    expect(options?.cache).toBe("no-store");
  });

  it("uses the documented pagination cap and rejects unexpected pages", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ page: 2, page_count: 3, workouts: [{ id: "workout-1" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const page = await getHevyPage(
      "workouts",
      2,
      { kind: "api_key", apiKey: "synthetic-key" },
      fetcher,
    );

    expect(page).toEqual({ page: 2, pageCount: 3, items: [{ id: "workout-1" }] });
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.searchParams.get("pageSize")).toBe("10");
    expect(url.searchParams.get("page")).toBe("2");

    fetcher.mockResolvedValueOnce(
      new Response(JSON.stringify({ page: 1, page_count: 3, workouts: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    await expect(
      getHevyPage("workouts", 2, { kind: "api_key", apiKey: "synthetic-key" }, fetcher),
    ).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("maps Hevy 429 without leaking response bodies and exposes a fixed-window retry time", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("private response body", { status: 429 }),
    );
    const before = Date.now();
    try {
      await getHevyUserInfo({ kind: "api_key", apiKey: "synthetic-key" }, fetcher);
      throw new Error("expected rate limit error");
    } catch (error) {
      expect(error).toBeInstanceOf(HevyApiError);
      expect(error).toMatchObject({ status: 429, code: "rate_limited" });
      expect((error as Error).message).not.toContain("private response body");
      expect((error as HevyApiError).retryAt?.getTime()).toBeGreaterThanOrEqual(before + 5 * 60_000);
    }
  });

  it("rotates the single-use refresh token using the documented server-side form request", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          access_token: "next-access",
          refresh_token: "next-refresh",
          expires_in: 3600,
          token_type: "Bearer",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const result = await refreshHevyToken(
      {
        kind: "oauth",
        accessToken: "old-access",
        refreshToken: "old-refresh",
        expiresAt: 0,
      },
      { clientId: "client-id", clientSecret: "client-secret" },
      fetcher,
    );

    expect(result).toMatchObject({
      kind: "oauth",
      accessToken: "next-access",
      refreshToken: "next-refresh",
    });
    const options = fetcher.mock.calls[0]?.[1];
    expect(options?.method).toBe("POST");
    expect(String(options?.body)).toContain("grant_type=refresh_token");
    expect(String(options?.body)).toContain("refresh_token=old-refresh");
  });
});
