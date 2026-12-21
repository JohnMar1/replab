import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { createAuth } from "@/lib/auth";
import type { DbHandle } from "@/lib/db";
import { users, workouts } from "@/lib/db/schema";
import { createTestDb } from "./helpers/db";

const BASE_URL = "http://localhost:3000";

function post(path: string, body: unknown, cookie?: string) {
  const headers = new Headers({ "content-type": "application/json", origin: BASE_URL });
  if (cookie) headers.set("cookie", cookie);
  return new Request(`${BASE_URL}/api/auth${path}`, { method: "POST", headers, body: JSON.stringify(body) });
}

function collectCookies(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
}

describe("database schema and authentication", () => {
  let handle: DbHandle;
  let auth: ReturnType<typeof createAuth>;

  beforeEach(async () => {
    handle = await createTestDb();
    auth = createAuth(handle.db, {
      nextCookies: false,
      secret: "test-secret-for-replab-auth-tests-0123456789",
      baseURL: BASE_URL,
    });
  });

  afterEach(async () => {
    await handle.close();
  });

  async function signUp(email: string, name: string) {
    const response = await auth.handler(
      post("/sign-up/email", { email, password: "correct-horse-battery", name }),
    );
    expect(response.status).toBe(200);
    return collectCookies(response);
  }

  it("signs up, issues a session cookie, and exposes default preferences", async () => {
    const cookie = await signUp("alex@example.com", "Alex Lifter");
    expect(cookie).toContain("better-auth.session_token");

    const sessionResponse = await auth.handler(
      new Request(`${BASE_URL}/api/auth/get-session`, { headers: { cookie } }),
    );
    expect(sessionResponse.status).toBe(200);
    const session = await sessionResponse.json();
    expect(session.user.email).toBe("alex@example.com");
    expect(session.user.name).toBe("Alex Lifter");
    expect(session.user.timezone).toBe("UTC");
    expect(session.user.units).toBe("kg");
    expect(session.user.weeklySessionGoal).toBeNull();
  });

  it("enforces the optional weekly session goal range in the database", async () => {
    const cookie = await signUp("goal@example.com", "Goal Lifter");
    const sessionResponse = await auth.handler(
      new Request(`${BASE_URL}/api/auth/get-session`, { headers: { cookie } }),
    );
    const session = await sessionResponse.json();
    const userId = session.user.id as string;
    await handle.db
      .update(users)
      .set({ weeklySessionGoal: 14 })
      .where(eq(users.id, userId));

    await expect(
      handle.db.update(users).set({ weeklySessionGoal: 15 }).where(eq(users.id, userId)),
    ).rejects.toThrow();
    const [saved] = await handle.db
      .select({ weeklySessionGoal: users.weeklySessionGoal })
      .from(users)
      .where(eq(users.id, userId));
    expect(saved.weeklySessionGoal).toBe(14);
  });

  it("rejects duplicate accounts and invalid credentials", async () => {
    await signUp("sam@example.com", "Sam");

    const duplicate = await auth.handler(
      post("/sign-up/email", { email: "sam@example.com", password: "another-password-123", name: "Sam Two" }),
    );
    expect(duplicate.status).toBeGreaterThanOrEqual(400);

    const wrongPassword = await auth.handler(
      post("/sign-in/email", { email: "sam@example.com", password: "not-the-password" }),
    );
    expect(wrongPassword.status).toBe(401);
  });

  it("signs in with valid credentials and clears the session on sign out", async () => {
    await signUp("jordan@example.com", "Jordan");

    const signIn = await auth.handler(
      post("/sign-in/email", { email: "jordan@example.com", password: "correct-horse-battery" }),
    );
    expect(signIn.status).toBe(200);
    const cookie = collectCookies(signIn);

    const before = await auth.handler(new Request(`${BASE_URL}/api/auth/get-session`, { headers: { cookie } }));
    expect((await before.json()).user.email).toBe("jordan@example.com");

    const signOut = await auth.handler(post("/sign-out", {}, cookie));
    expect(signOut.status).toBe(200);
    const cleared = collectCookies(signOut);
    const after = await auth.handler(new Request(`${BASE_URL}/api/auth/get-session`, { headers: { cookie: cleared } }));
    expect(await after.json()).toBeNull();
  });

  it("keeps one user's workouts invisible and immutable to another user", async () => {
    await signUp("owner@example.com", "Owner");
    await signUp("other@example.com", "Other");
    const [owner] = await handle.db.select().from(users).where(eq(users.email, "owner@example.com"));
    const [other] = await handle.db.select().from(users).where(eq(users.email, "other@example.com"));

    await handle.db.insert(workouts).values({
      id: "workout-owner",
      userId: owner.id,
      title: "Owner upper body",
      status: "completed",
      timezone: "UTC",
    });

    // Scoped read: user B cannot see user A's workout.
    const visibleToOther = await handle.db
      .select()
      .from(workouts)
      .where(and(eq(workouts.id, "workout-owner"), eq(workouts.userId, other.id)));
    expect(visibleToOther).toHaveLength(0);

    // Scoped write: user B cannot mutate user A's workout.
    const mutated = await handle.db
      .update(workouts)
      .set({ title: "Hijacked" })
      .where(and(eq(workouts.id, "workout-owner"), eq(workouts.userId, other.id)))
      .returning({ id: workouts.id });
    expect(mutated).toHaveLength(0);

    const [unchanged] = await handle.db.select().from(workouts).where(eq(workouts.id, "workout-owner"));
    expect(unchanged.title).toBe("Owner upper body");
  });

  it("allows only one active workout per user and cascades on user deletion", async () => {
    await signUp("active@example.com", "Active");
    const [user] = await handle.db.select().from(users).where(eq(users.email, "active@example.com"));

    await handle.db.insert(workouts).values({
      id: "active-1",
      userId: user.id,
      title: "Session 1",
      status: "active",
      timezone: "UTC",
    });
    await expect(
      handle.db.insert(workouts).values({
        id: "active-2",
        userId: user.id,
        title: "Session 2",
        status: "active",
        timezone: "UTC",
      }),
    ).rejects.toThrow();

    await handle.db.delete(users).where(eq(users.id, user.id));
    expect(await handle.db.select().from(workouts)).toHaveLength(0);
  });
});
