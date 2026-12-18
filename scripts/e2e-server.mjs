/**
 * Starts a database-migrated production build for Playwright E2E tests.
 * Uses an isolated, freshly recreated PGlite directory and a fixed test secret
 * so the suite never touches the development database or real credentials.
 */
import { spawn, spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = process.env.E2E_PORT ?? "3100";
const dataDir = path.join(root, ".data", "e2e-pglite");

rmSync(dataDir, { recursive: true, force: true });

const env = {
  ...process.env,
  PGLITE_DATA_DIR: dataDir,
  DATABASE_URL: "",
  BETTER_AUTH_SECRET: "replab-e2e-only-secret-do-not-use-in-production-0123456789",
  BETTER_AUTH_URL: `http://127.0.0.1:${port}`,
  NEXT_TELEMETRY_DISABLED: "1",
  NODE_ENV: "production",
};

const tsxCli = path.join(root, "node_modules", "tsx", "dist", "cli.mjs");
const migrate = spawnSync(process.execPath, [tsxCli, "scripts/migrate.ts"], {
  cwd: root,
  env,
  stdio: "inherit",
});
if (migrate.status !== 0) {
  process.exit(migrate.status ?? 1);
}

const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
const server = spawn(process.execPath, [nextBin, "start", "-p", port, "-H", "127.0.0.1"], {
  cwd: root,
  env,
  stdio: "inherit",
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.kill(signal);
  });
}
server.on("exit", (code) => {
  process.exit(code ?? 0);
});
