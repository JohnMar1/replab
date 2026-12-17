import { mkdirSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzleNodePg } from "drizzle-orm/node-postgres";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { Pool } from "pg";
import * as schema from "./schema";

/**
 * Both PGlite (local dev/tests) and node-postgres expose the same Drizzle
 * PostgreSQL query builder. Repositories depend on this shared type only.
 */
export type AppDb = PgDatabase<PgQueryResultHKT, typeof schema>;
export type DbDriver = "pglite" | "pg";

export interface DbHandle {
  db: AppDb;
  driver: DbDriver;
  close: () => Promise<void>;
}

export function resolvePgliteDir(): string {
  return process.env.PGLITE_DATA_DIR
    ? path.resolve(process.env.PGLITE_DATA_DIR)
    : path.join(process.cwd(), ".data", "pglite");
}

/** In-memory when dataDir is omitted. Used by tests. */
export function createPgliteHandle(dataDir?: string): DbHandle {
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  const client = dataDir ? new PGlite(dataDir) : new PGlite();
  const db = drizzlePglite(client, { schema }) as unknown as AppDb;
  return {
    db,
    driver: "pglite",
    close: async () => {
      await client.close();
    },
  };
}

export function createPgHandle(connectionString: string): DbHandle {
  const pool = new Pool({ connectionString });
  const db = drizzleNodePg(pool, { schema }) as unknown as AppDb;
  return {
    db,
    driver: "pg",
    close: async () => {
      await pool.end();
    },
  };
}

export function createDbHandle(): DbHandle {
  if (process.env.DATABASE_URL) return createPgHandle(process.env.DATABASE_URL);
  return createPgliteHandle(resolvePgliteDir());
}

const globalForDb = globalThis as unknown as { __replabDbHandle?: DbHandle };

/** Singleton handle so dev HMR does not open a second PGlite instance. */
export function getDbHandle(): DbHandle {
  globalForDb.__replabDbHandle ??= createDbHandle();
  return globalForDb.__replabDbHandle;
}

export function getDb(): AppDb {
  return getDbHandle().db;
}
