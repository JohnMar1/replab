import { describe, expect, it } from "vitest";
import {
  DEVELOPMENT_AUTH_SECRET,
  validateAuthBaseUrl,
  validateAuthSecret,
  validateEnv,
} from "@/lib/env";

const VALID_SECRET = "s3cr3t-9f8e7d6c5b4a3210-fedcba9876543210";
const VALID_DB = "postgresql://replab:secret@db:5432/replab";

function codes(issues: { code: string }[]): string[] {
  return issues.map((issue) => issue.code);
}

describe("production environment validation", () => {
  it("accepts a complete HTTPS production configuration", () => {
    const result = validateEnv({
      NODE_ENV: "production",
      BETTER_AUTH_SECRET: VALID_SECRET,
      BETTER_AUTH_URL: "https://replab.example.com",
      DATABASE_URL: VALID_DB,
    });
    expect(result.ok).toBe(true);
    expect(result.mode).toBe("production");
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it("rejects a missing, short, fallback or placeholder secret", () => {
    const base = {
      NODE_ENV: "production",
      BETTER_AUTH_URL: "https://replab.example.com",
      DATABASE_URL: VALID_DB,
    };
    expect(codes(validateEnv(base).errors)).toContain("auth_secret_missing");
    expect(codes(validateEnv({ ...base, BETTER_AUTH_SECRET: "too-short" }).errors)).toContain(
      "auth_secret_too_short",
    );
    expect(codes(validateEnv({ ...base, BETTER_AUTH_SECRET: DEVELOPMENT_AUTH_SECRET }).errors)).toContain(
      "auth_secret_development_fallback",
    );
    expect(
      codes(validateEnv({ ...base, BETTER_AUTH_SECRET: "replace-with-openssl-rand-base64-32" }).errors),
    ).toContain("auth_secret_placeholder");
  });

  it("requires HTTPS public auth origins but allows loopback testing origins", () => {
    expect(validateAuthBaseUrl("https://replab.example.com", true).url).toBe("https://replab.example.com");
    expect(validateAuthBaseUrl("http://127.0.0.1:3100", true).url).toBe("http://127.0.0.1:3100");
    expect(validateAuthBaseUrl("http://localhost:3000", true).url).toBe("http://localhost:3000");
    expect(validateAuthBaseUrl("http://replab.example.com", true).issue?.code).toBe("auth_url_insecure");
    expect(validateAuthBaseUrl("https://replab.example.com/app", true).issue?.code).toBe(
      "auth_url_not_origin",
    );
    expect(validateAuthBaseUrl("ftp://replab.example.com", true).issue?.code).toBe("auth_url_protocol");
    expect(validateAuthBaseUrl("https://user:pass@replab.example.com", true).issue?.code).toBe(
      "auth_url_credentials",
    );
    expect(validateAuthBaseUrl(undefined, true).issue?.code).toBe("auth_url_missing");
  });

  it("rejects non-PostgreSQL DATABASE_URL values and warns about single-process PGlite", () => {
    const result = validateEnv({
      NODE_ENV: "production",
      BETTER_AUTH_SECRET: VALID_SECRET,
      BETTER_AUTH_URL: "https://replab.example.com",
      DATABASE_URL: "mysql://root@localhost/replab",
    });
    expect(result.ok).toBe(false);
    expect(codes(result.errors)).toContain("database_url_protocol");

    const pglite = validateEnv({
      NODE_ENV: "production",
      BETTER_AUTH_SECRET: VALID_SECRET,
      BETTER_AUTH_URL: "https://replab.example.com",
    });
    expect(pglite.ok).toBe(true);
    expect(codes(pglite.warnings)).toContain("pglite_in_production");
  });
});

describe("development environment validation", () => {
  it("uses the development fallbacks when variables are omitted", () => {
    const result = validateEnv({ NODE_ENV: "development" });
    expect(result.ok).toBe(true);
    expect(result.mode).toBe("development");
    expect(codes(result.warnings)).toEqual(
      expect.arrayContaining(["auth_secret_missing", "auth_url_missing"]),
    );
    expect(validateAuthSecret(undefined, false).secret).toBe(DEVELOPMENT_AUTH_SECRET);
    expect(validateAuthBaseUrl(undefined, false).url).toBe("http://localhost:3000");
  });

  it("rejects explicit invalid values instead of silently falling back", () => {
    const result = validateEnv({
      NODE_ENV: "development",
      BETTER_AUTH_SECRET: "short",
      BETTER_AUTH_URL: "not a url",
    });
    expect(result.ok).toBe(false);
    expect(codes(result.errors)).toEqual(
      expect.arrayContaining(["auth_secret_too_short", "auth_url_invalid"]),
    );
  });
});
