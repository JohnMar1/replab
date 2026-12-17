import { createPgliteHandle, type DbHandle } from "@/lib/db";
import { migrateDatabase } from "@/lib/db/migrate";

/** Fresh in-memory PostgreSQL (PGlite) database with all migrations applied. */
export async function createTestDb(): Promise<DbHandle> {
  const handle = createPgliteHandle();
  await migrateDatabase(handle.db, handle.driver);
  return handle;
}
