import { eq } from "drizzle-orm";
import type { AppDb } from "@/lib/db";
import { hevyConnections } from "@/lib/db/schema";
import { newConnectionId } from "./sync";
import { sealHevyCredentials } from "./credentials";
import type { HevyCredentials, HevyUserInfo } from "./types";

export async function saveHevyConnection(
  db: AppDb,
  userId: string,
  authType: "api_key" | "oauth",
  credentials: HevyCredentials,
  account: HevyUserInfo,
): Promise<{ ok: true; connectionId: string } | { ok: false; error: string }> {
  if (!account.id) {
    return { ok: false, error: "Hevy did not return a stable account ID. Try reconnecting." };
  }
  const [existing] = await db
    .select({ id: hevyConnections.id, hevyUserId: hevyConnections.hevyUserId })
    .from(hevyConnections)
    .where(eq(hevyConnections.userId, userId))
    .limit(1);
  if (existing?.hevyUserId && existing.hevyUserId !== account.id) {
    return {
      ok: false,
      error: "Disconnect the current Hevy account before connecting a different one.",
    };
  }

  const now = new Date();
  const connectionId = existing?.id ?? newConnectionId();
  const values = {
    id: connectionId,
    userId,
    authType,
    encryptedCredentials: sealHevyCredentials(credentials),
    hevyUserId: account.id,
    hevyUsername: account.username,
    status: "connected" as const,
    syncPhase: "exercise_templates" as const,
    syncPage: 1,
    syncMode: null,
    syncStartedAt: null,
    syncLeaseUntil: null,
    syncCursorAt: null,
    syncRequestedAt: now,
    retryAfterAt: null,
    lastSyncAt: existing ? undefined : null,
    lastSyncError: null,
    updatedAt: now,
  };
  if (!existing) {
    await db.insert(hevyConnections).values(values);
  } else {
    await db
      .update(hevyConnections)
      .set({
        authType: values.authType,
        encryptedCredentials: values.encryptedCredentials,
        hevyUserId: values.hevyUserId,
        hevyUsername: values.hevyUsername,
        status: values.status,
        syncPhase: values.syncPhase,
        syncPage: values.syncPage,
        syncMode: values.syncMode,
        syncStartedAt: values.syncStartedAt,
        syncLeaseUntil: values.syncLeaseUntil,
        syncCursorAt: values.syncCursorAt,
        syncRequestedAt: values.syncRequestedAt,
        retryAfterAt: values.retryAfterAt,
        lastSyncError: values.lastSyncError,
        updatedAt: values.updatedAt,
      })
      .where(eq(hevyConnections.id, existing.id));
  }
  return { ok: true, connectionId };
}
