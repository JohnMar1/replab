/**
 * Pure environment validation shared by the preflight CLI, auth configuration
 * and tests. This module never reads or mutates process state at import time.
 */

export const DEVELOPMENT_AUTH_SECRET = "replab-local-development-secret-not-for-production-use";
export const MIN_PRODUCTION_SECRET_LENGTH = 32;

export type EnvRecord = Record<string, string | undefined>;

export interface EnvIssue {
  code: string;
  message: string;
}

export interface EnvValidationOptions {
  /** Force production rules (used by `npm run preflight` and `npm start`). */
  production?: boolean;
}

export interface EnvValidationResult {
  ok: boolean;
  mode: "production" | "development";
  errors: EnvIssue[];
  warnings: EnvIssue[];
}

const PLACEHOLDER_SECRET_PATTERN = /change[-_ ]?me|replace[-_ ]?with|your[-_ ]?secret|placeholder|example[-_ ]?secret/i;

function isLoopbackHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "::1" ||
    normalized.endsWith(".localhost")
  );
}

export function isProductionRuntime(env: EnvRecord = process.env): boolean {
  return env.NODE_ENV === "production";
}

export function validateAuthSecret(
  value: string | undefined,
  production: boolean,
): { secret: string | null; issue: EnvIssue | null } {
  const configured = value?.trim() ?? "";
  if (!configured) {
    if (production) {
      return {
        secret: null,
        issue: {
          code: "auth_secret_missing",
          message:
            "BETTER_AUTH_SECRET is required in production. Generate at least 32 random characters (for example: openssl rand -base64 32).",
        },
      };
    }
    return { secret: DEVELOPMENT_AUTH_SECRET, issue: null };
  }
  if (configured === DEVELOPMENT_AUTH_SECRET) {
    return {
      secret: null,
      issue: {
        code: "auth_secret_development_fallback",
        message: "BETTER_AUTH_SECRET must not use the development fallback value.",
      },
    };
  }
  if (configured.length < MIN_PRODUCTION_SECRET_LENGTH) {
    return {
      secret: null,
      issue: {
        code: "auth_secret_too_short",
        message: `BETTER_AUTH_SECRET must be at least ${MIN_PRODUCTION_SECRET_LENGTH} characters long.`,
      },
    };
  }
  if (PLACEHOLDER_SECRET_PATTERN.test(configured)) {
    return {
      secret: null,
      issue: {
        code: "auth_secret_placeholder",
        message: "BETTER_AUTH_SECRET still looks like a placeholder. Replace it with a random secret.",
      },
    };
  }
  return { secret: configured, issue: null };
}

export function validateAuthBaseUrl(
  value: string | undefined,
  production: boolean,
): { url: string | null; issue: EnvIssue | null } {
  const configured = value?.trim() ?? "";
  if (!configured) {
    if (production) {
      return {
        url: null,
        issue: {
          code: "auth_url_missing",
          message:
            "BETTER_AUTH_URL is required in production and must be the exact public origin users visit (for example https://replab.example.com).",
        },
      };
    }
    return { url: "http://localhost:3000", issue: null };
  }

  let parsed: URL;
  try {
    parsed = new URL(configured);
  } catch {
    return {
      url: null,
      issue: {
        code: "auth_url_invalid",
        message: "BETTER_AUTH_URL must be a valid absolute URL (for example https://replab.example.com).",
      },
    };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return {
      url: null,
      issue: {
        code: "auth_url_protocol",
        message: "BETTER_AUTH_URL must use https:// (http:// is only accepted for local loopback hosts).",
      },
    };
  }
  if (parsed.username || parsed.password) {
    return {
      url: null,
      issue: {
        code: "auth_url_credentials",
        message: "BETTER_AUTH_URL must not contain credentials.",
      },
    };
  }
  if (production && parsed.protocol === "http:" && !isLoopbackHost(parsed.hostname)) {
    return {
      url: null,
      issue: {
        code: "auth_url_insecure",
        message:
          "BETTER_AUTH_URL must use https:// in production. Plain http:// is only accepted for localhost/loopback testing.",
      },
    };
  }
  if (parsed.pathname !== "/" || parsed.search || parsed.hash) {
    return {
      url: null,
      issue: {
        code: "auth_url_not_origin",
        message: "BETTER_AUTH_URL must be an origin only, without a path, query or fragment.",
      },
    };
  }

  return { url: parsed.origin, issue: null };
}

function validateDatabaseUrl(value: string | undefined): EnvIssue | null {
  const configured = value?.trim() ?? "";
  if (!configured) return null;
  let parsed: URL;
  try {
    parsed = new URL(configured);
  } catch {
    return {
      code: "database_url_invalid",
      message: "DATABASE_URL must be a valid PostgreSQL connection string.",
    };
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    return {
      code: "database_url_protocol",
      message: "DATABASE_URL must start with postgres:// or postgresql://.",
    };
  }
  return null;
}

/**
 * Validates environment configuration. Production rules are strict; development
 * allows the local PGlite and auth-secret fallbacks with warnings only.
 */
export function validateEnv(
  env: EnvRecord = process.env,
  options: EnvValidationOptions = {},
): EnvValidationResult {
  const production = options.production === true || isProductionRuntime(env);
  const mode = production ? ("production" as const) : ("development" as const);
  const errors: EnvIssue[] = [];
  const warnings: EnvIssue[] = [];

  if (env.NODE_ENV && env.NODE_ENV !== "production" && env.NODE_ENV !== "development" && env.NODE_ENV !== "test") {
    warnings.push({
      code: "node_env_unknown",
      message: `NODE_ENV is "${env.NODE_ENV}"; expected production, development or test.`,
    });
  }

  if (!env.BETTER_AUTH_SECRET?.trim()) {
    if (production) {
      const secret = validateAuthSecret(undefined, true);
      if (secret.issue) errors.push(secret.issue);
    } else {
      warnings.push({
        code: "auth_secret_missing",
        message: "BETTER_AUTH_SECRET is not set. Using the development fallback locally.",
      });
    }
  } else {
    const secret = validateAuthSecret(env.BETTER_AUTH_SECRET, production);
    if (secret.issue) errors.push(secret.issue);
  }

  if (!env.BETTER_AUTH_URL?.trim()) {
    if (production) {
      const baseUrl = validateAuthBaseUrl(undefined, true);
      if (baseUrl.issue) errors.push(baseUrl.issue);
    } else {
      warnings.push({
        code: "auth_url_missing",
        message: "BETTER_AUTH_URL is not set. Using http://localhost:3000 locally.",
      });
    }
  } else {
    const baseUrl = validateAuthBaseUrl(env.BETTER_AUTH_URL, production);
    if (baseUrl.issue) errors.push(baseUrl.issue);
  }

  const databaseIssue = validateDatabaseUrl(env.DATABASE_URL);
  if (databaseIssue) errors.push(databaseIssue);

  if (production && !env.DATABASE_URL?.trim()) {
    warnings.push({
      code: "pglite_in_production",
      message:
        "DATABASE_URL is not set. Production will use single-process PGlite storage, which is not safe for multiple instances. Use PostgreSQL for public deployments.",
    });
  }

  return { ok: errors.length === 0, mode, errors, warnings };
}
