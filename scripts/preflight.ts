import { validateEnv } from "../lib/env";

try {
  process.loadEnvFile?.(".env");
} catch {
  // .env is optional; host environment variables may be used instead.
}

const result = validateEnv(process.env, {
  production: process.argv.includes("--production") || process.env.NODE_ENV === "production",
});

for (const warning of result.warnings) {
  console.warn(`[preflight][warn] ${warning.message}`);
}
for (const error of result.errors) {
  console.error(`[preflight][error] ${error.message}`);
}

if (!result.ok) {
  console.error(`\nRepLab ${result.mode} preflight failed with ${result.errors.length} error(s).`);
  process.exit(1);
}

console.log(`RepLab ${result.mode} environment preflight passed.`);
