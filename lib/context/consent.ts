import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import type { AppDb } from "../db";
import { consents } from "../db/schema";

/** Purpose/version pair stored when a user saves optional training context. */
export const OPTIONAL_CONTEXT_PURPOSE = "optional_context";
export const OPTIONAL_CONTEXT_VERSION = "1";

export interface ConsentDTO {
  id: string;
  purpose: string;
  version: string;
  grantedAt: string | null;
  withdrawnAt: string | null;
}

export interface ConsentStatus {
  purpose: string;
  version: string;
  active: boolean;
  latest: ConsentDTO | null;
  history: ConsentDTO[];
}

function toConsentDTO(row: typeof consents.$inferSelect): ConsentDTO {
  return {
    id: row.id,
    purpose: row.purpose,
    version: row.version,
    grantedAt: row.grantedAt ? row.grantedAt.toISOString() : null,
    withdrawnAt: row.withdrawnAt ? row.withdrawnAt.toISOString() : null,
  };
}

export async function listConsentHistory(
  db: AppDb,
  userId: string,
  purpose = OPTIONAL_CONTEXT_PURPOSE,
): Promise<ConsentDTO[]> {
  const rows = await db
    .select()
    .from(consents)
    .where(and(eq(consents.userId, userId), eq(consents.purpose, purpose)))
    .orderBy(desc(consents.grantedAt));
  return rows.map(toConsentDTO);
}

export async function getOptionalContextConsent(
  db: AppDb,
  userId: string,
): Promise<ConsentStatus> {
  const history = await listConsentHistory(db, userId);
  const activeRow = history.find((row) => row.withdrawnAt === null) ?? null;
  return {
    purpose: OPTIONAL_CONTEXT_PURPOSE,
    version: OPTIONAL_CONTEXT_VERSION,
    active: activeRow !== null,
    latest: history[0] ?? null,
    history,
  };
}

/**
 * Grants optional-context consent once. Existing active consent is returned
 * unchanged so repeated check-in saves do not create duplicate history rows.
 */
export async function grantOptionalContextConsent(
  db: AppDb,
  userId: string,
  now = new Date(),
): Promise<ConsentDTO> {
  const [existing] = await db
    .select()
    .from(consents)
    .where(
      and(
        eq(consents.userId, userId),
        eq(consents.purpose, OPTIONAL_CONTEXT_PURPOSE),
        isNull(consents.withdrawnAt),
      ),
    )
    .limit(1);
  if (existing) return toConsentDTO(existing);

  const [inserted] = await db
    .insert(consents)
    .values({
      id: randomUUID(),
      userId,
      purpose: OPTIONAL_CONTEXT_PURPOSE,
      version: OPTIONAL_CONTEXT_VERSION,
      grantedAt: now,
      withdrawnAt: null,
    })
    .returning();
  return toConsentDTO(inserted);
}

/**
 * Withdraws every active optional-context consent. The history rows remain so
 * the user can see what was granted and when; deleting check-in data is a
 * separate explicit action.
 */
export async function withdrawOptionalContextConsent(
  db: AppDb,
  userId: string,
  now = new Date(),
): Promise<number> {
  const rows = await db
    .update(consents)
    .set({ withdrawnAt: now })
    .where(
      and(
        eq(consents.userId, userId),
        eq(consents.purpose, OPTIONAL_CONTEXT_PURPOSE),
        isNull(consents.withdrawnAt),
      ),
    )
    .returning({ id: consents.id });
  return rows.length;
}
