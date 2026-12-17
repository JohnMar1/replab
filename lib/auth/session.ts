import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "../auth";
import type { Units } from "../types";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  timezone: string;
  units: Units;
}

function toSessionUser(user: Record<string, unknown>): SessionUser {
  return {
    id: String(user.id),
    name: String(user.name ?? ""),
    email: String(user.email ?? ""),
    timezone: typeof user.timezone === "string" && user.timezone ? user.timezone : "UTC",
    units: user.units === "lb" ? "lb" : "kg",
  };
}

export async function getOptionalUser(): Promise<SessionUser | null> {
  const requestHeaders = await headers();
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  if (!session) return null;
  return toSessionUser(session.user as unknown as Record<string, unknown>);
}

export function safeNextPath(raw: unknown): string {
  if (typeof raw !== "string") return "/today";
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return "/today";
  return raw;
}

/** Server pages/actions call this; unauthenticated visitors are sent to sign in. */
export async function requireUser(nextPath?: string): Promise<SessionUser> {
  const user = await getOptionalUser();
  if (!user) {
    redirect(nextPath ? `/sign-in?next=${encodeURIComponent(nextPath)}` : "/sign-in");
  }
  return user;
}
