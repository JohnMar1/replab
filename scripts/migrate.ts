export {};

try {
  process.loadEnvFile?.(".env");
} catch {
  // .env is optional; environment variables may be provided by the host.
}

const { createDbHandle } = await import("../lib/db/index");
const { migrateDatabase } = await import("../lib/db/migrate");
const { seedBuiltInExercises } = await import("../lib/db/seed");

const handle = createDbHandle();
try {
  await migrateDatabase(handle.db, handle.driver);
  await seedBuiltInExercises(handle.db);
  console.log(`RepLab database (${handle.driver}) is up to date.`);
} catch (error) {
  console.error("Database migration failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await handle.close();
}
