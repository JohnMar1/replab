# Self-hosting RepLab

RepLab is a standard Next.js server backed by PostgreSQL. You can run it with Docker
Compose (recommended) or directly with Node.js behind your own process manager and
reverse proxy.

## Production checklist

- [ ] Set `BETTER_AUTH_SECRET` to at least 32 random characters (for example
      `openssl rand -base64 32`). Never reuse the development fallback.
- [ ] Set `BETTER_AUTH_URL` to the exact public origin users visit, including
      `https://` when behind TLS. Better Auth validates request origins against it.
- [ ] Use PostgreSQL with persistent storage and regular backups. PGlite is for local
      development and tests only.
- [ ] Keep `.env` out of Git and restrict file permissions (`chmod 600 .env`).
- [ ] Terminate TLS at a reverse proxy or managed load balancer and forward
      `X-Forwarded-Proto`/`Host` correctly.
- [ ] Monitor `GET /api/health`; it returns `200 {"ok":true}` when the process can
      query the database and `503` otherwise.
- [ ] Do not expose the database port publicly.

## Docker Compose

Create an untracked `.env` next to `compose.yaml`:

```sh
cat > .env <<'EOF'
# URL-safe PostgreSQL password (letters, digits, dashes or underscores).
POSTGRES_PASSWORD=replace-with-a-long-url-safe-password
POSTGRES_USER=replab
POSTGRES_DB=replab

# At least 32 random characters.
BETTER_AUTH_SECRET=replace-with-openssl-rand-base64-32
BETTER_AUTH_URL=https://replab.example.com

# Optional: host port mapped to the app container (defaults to 3000).
APP_PORT=3000
EOF
```

Then build and start:

```sh
docker compose up -d --build
docker compose ps
docker compose logs -f app
```

The app container runs `npm run start`, which applies committed SQL migrations, seeds the
built-in exercise catalog, runs the production environment preflight and then starts
Next.js. `docker compose` waits for PostgreSQL's health check first, and the app container
exposes its own health check through `/api/health`. The app port is bound to
`127.0.0.1` by default so a reverse proxy on the host can terminate TLS.

For a step-by-step public HTTPS deployment with Caddy, DNS, smoke checks, upgrades and
rollback, see [`deployment.md`](./deployment.md).

### Updating

```sh
git pull
docker compose up -d --build
```

Migrations are additive or forward-only SQL files in `drizzle/`; back up the database
before upgrading across releases.

### Backups and restore

Back up the PostgreSQL volume with `pg_dump`:

```sh
docker compose exec -T db pg_dump -U replab -d replab --format=custom > replab-$(date +%F).dump
```

Restore into a fresh database with `pg_restore`:

```sh
docker compose exec -T db pg_restore -U replab -d replab --clean --if-exists < replab-YYYY-MM-DD.dump
```

The named volume `replab-db` holds PostgreSQL data. Removing it (`docker compose down
-v`) permanently deletes the database. Application users can also download their own
versioned JSON/CSV export or delete their account from `/settings`.

## Manual Node.js deployment

Requirements: Node.js 20.12+ (24 recommended), PostgreSQL 14+, and a process manager
such as systemd or pm2.

```sh
npm ci
npm run build
DATABASE_URL='postgres://replab:password@127.0.0.1:5432/replab' \
BETTER_AUTH_SECRET='...' \
BETTER_AUTH_URL='https://replab.example.com' \
npm start
```

`npm start` runs `npm run db:migrate` first and then `next start`. Run it as an
unprivileged user and keep the environment variables in a secret manager or a
`chmod 600` environment file.

Example systemd unit (`/etc/systemd/system/replab.service`):

```ini
[Unit]
Description=RepLab
After=network.target postgresql.service

[Service]
Type=simple
User=replab
WorkingDirectory=/srv/replab
EnvironmentFile=/srv/replab/.env
ExecStart=/usr/bin/npm start
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Example nginx reverse-proxy location:

```nginx
location / {
  proxy_pass http://127.0.0.1:3000;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

## Local development with PGlite

When `DATABASE_URL` is unset, RepLab stores data in an embedded PostgreSQL-compatible
PGlite database at `.data/pglite` (or `PGLITE_DATA_DIR`). This keeps local setup
zero-infrastructure, but PGlite is single-process: do not run multiple app instances
or point production traffic at it. For a single self-hosted instance you may mount a
persistent volume at `/app/.data` and set `PGLITE_DATA_DIR=/app/.data/pglite`, but
PostgreSQL is strongly recommended.

## Privacy and security notes

- Sessions use HttpOnly cookies managed by Better Auth; passwords are hashed by Better
  Auth and never returned by application APIs or exports.
- `/api/export` is authenticated, user-scoped, sent with `Cache-Control: no-store` and
  excludes credential/session tables.
- Account deletion verifies the current password through Better Auth and cascades all
  user-owned rows (routines, workouts, sets, check-ins, experiments and consents).
- Device-local workout drafts live only in the browser's `localStorage` for recovery
  and are cleared when saved, discarded, on sign-out and on account deletion. They are
  never sent anywhere except the normal autosave API for that user's workout.
- There is no full offline write queue or service worker yet; offline logging keeps a
  local draft and retries when the connection returns.
- RepLab does not ship analytics/tracking scripts or third-party CDNs.

## License

No open-source license has been selected for this repository yet. Add one only after
the project owner approves it.
