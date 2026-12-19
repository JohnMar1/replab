import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import type { AppDb } from "./db";
import { getDb } from "./db";
import * as schema from "./db/schema";

/**
 * Development-only fallback secret. Production deployments must set
 * BETTER_AUTH_SECRET (see .env.example).
 */
const DEVELOPMENT_SECRET = "replab-local-development-secret-not-for-production-use";

export interface CreateAuthOptions {
  secret?: string;
  baseURL?: string;
  /** Disabled in tests that call the auth API outside a Next.js request scope. */
  nextCookies?: boolean;
}

export function createAuth(db: AppDb, options: CreateAuthOptions = {}) {
  return betterAuth({
    secret: options.secret ?? process.env.BETTER_AUTH_SECRET ?? DEVELOPMENT_SECRET,
    baseURL: options.baseURL ?? process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
    database: drizzleAdapter(db, {
      provider: "pg",
      schema,
      usePlural: true,
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      autoSignIn: true,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    rateLimit: {
      // In-memory per-instance limiter for auth endpoints in production.
      // Multi-instance deployments should use a shared store (see README).
      enabled: process.env.NODE_ENV === "production",
      window: 60,
      max: 120,
      customRules: {
        "/sign-in/email": { window: 60, max: 10 },
        "/sign-up/email": { window: 60, max: 10 },
      },
    },
    user: {
      // Required for the settings page's password-confirmed account deletion flow.
      deleteUser: { enabled: true },
      additionalFields: {
        timezone: {
          type: "string",
          required: false,
          defaultValue: "UTC",
          input: false,
        },
        units: {
          type: "string",
          required: false,
          defaultValue: "kg",
          input: false,
        },
      },
    },
    plugins: options.nextCookies === false ? [] : [nextCookies()],
  });
}

export type Auth = ReturnType<typeof createAuth>;

const globalForAuth = globalThis as unknown as { __replabAuth?: Auth };

/** Lazily creates the auth instance so builds do not open the database. */
export function getAuth(): Auth {
  globalForAuth.__replabAuth ??= createAuth(getDb());
  return globalForAuth.__replabAuth;
}
