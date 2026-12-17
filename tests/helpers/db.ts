import { randomUUID } from "node:crypto";
import { createPgliteHandle, type DbHandle } from "@/lib/db";
import { migrateDatabase } from "@/lib/db/migrate";
import { users } from "@/lib/db/schema";
import { seedBuiltInExercises } from "@/lib/db/seed";

/** Fresh in-memory PostgreSQL (PGlite) database with migrations and seed data. */
export async function createTestDb(): Promise<DbHandle> {
  const handle = createPgliteHandle();
  await migrateDatabase(handle.db, handle.driver);
  await seedBuiltInExercises(handle.db);
  return handle;
}

export async function createTestUser(handle: DbHandle, email: string, name = "Test User") {
  const [row] = await handle.db
    .insert(users)
    .values({ id: randomUUID(), name, email })
    .returning();
  return row;
}
