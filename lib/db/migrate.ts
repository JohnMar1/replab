import path from "node:path";
import { migrate as migrateNodePg } from "drizzle-orm/node-postgres/migrator";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import type { AppDb, DbDriver } from "./index";

export function defaultMigrationsFolder(): string {
  return path.join(process.cwd(), "drizzle");
}

/** Applies committed SQL migrations with the driver that matches the database. */
export async function migrateDatabase(
  db: AppDb,
  driver: DbDriver,
  migrationsFolder = defaultMigrationsFolder(),
): Promise<void> {
  const options = { migrationsFolder };
  if (driver === "pglite") {
    await migratePglite(db as Parameters<typeof migratePglite>[0], options);
    return;
  }
  await migrateNodePg(db as Parameters<typeof migrateNodePg>[0], options);
}
