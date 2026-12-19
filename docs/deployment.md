# Deploying RepLab publicly with HTTPS

This runbook covers a single-node public deployment of RepLab with Docker Compose,
PostgreSQL and Caddy (automatic TLS) on a Linux VM. It is written to be executable
without hosting-specific credentials; buying a domain, creating DNS records and running
the commands on a host remain operator tasks.

Related documentation: [`self-hosting.md`](./self-hosting.md) for Compose/backups/manual
Node deployment details, and [`import-format.md`](./import-format.md) for data portability.

## 1. Prepare the host

Recommended baseline: Ubuntu 24.04 LTS, 2 vCPU / 2 GB RAM, a public IPv4 (and optionally
IPv6) address, Docker Engine 27+ with the Compose v2 plugin, and a domain or subdomain you
control. Open inbound TCP 80 and 443 only. Do not open 5432 or 3000 publicly.

Point a DNS `A` record (and `AAAA` if IPv6 exists) for `replab.example.com` at the host.
Confirm it resolves before requesting certificates:

```sh
dig +short replab.example.com
```

## 2. Configure secrets and environment

Clone a tagged release (or a commit you have verified in CI) and create an untracked
`.env` next to `compose.yaml`:

```sh
git clone https://github.com/JohnMar1/replab.git /srv/replab
cd /srv/replab
git checkout <release-tag-or-commit>
cp .env.example .env
chmod 600 .env
```

Edit `.env` and set only these values for the Compose stack:

```dotenv
POSTGRES_DB=replab
POSTGRES_USER=replab
# URL-safe random password, e.g. `openssl rand -hex 24`.
POSTGRES_PASSWORD=<random-url-safe-password>
# At least 32 random characters, e.g. `openssl rand -base64 32`.
BETTER_AUTH_SECRET=<random-secret>
# Exact public HTTPS origin users visit, no trailing path.
BETTER_AUTH_URL=https://replab.example.com
# The app binds to 127.0.0.1 by default; Caddy on the host proxies to it.
APP_HOST=127.0.0.1
APP_PORT=3000
```

Notes:

- `npm run preflight` (also run by `npm start` and the container command) rejects a
  missing/short/placeholder `BETTER_AUTH_SECRET`, and rejects an invalid or non-HTTPS
  `BETTER_AUTH_URL` for non-loopback hosts in production. Treat a failed start as a
  configuration error, not something to bypass.
- Compose injects `DATABASE_URL` pointing at the `db` service; startup applies SQL
  migrations and seeds the built-in exercise catalog before Next.js serves traffic.
- Changing `BETTER_AUTH_SECRET` later invalidates existing sessions; users must sign in
  again. Plan rotation accordingly.

## 3. Start the stack and verify health

```sh
docker compose up -d --build --wait --wait-timeout 240
docker compose ps
curl -fsS https://replab.example.com/api/health
```

Expected health payload: `{"ok":true,"service":"replab"}` with HTTP 200 and
`Cache-Control: no-store`. A 503 means the app cannot query PostgreSQL; inspect
`docker compose logs app db`.

Run the production preflight inside the built image as an extra check:

```sh
docker compose run --rm --no-deps app npm run preflight
```

## 4. Terminate TLS with Caddy

Install Caddy on the host (official package repository or the static binary). Use a
minimal `/etc/caddy/Caddyfile`:

```caddyfile
replab.example.com {
	encode zstd gzip
	reverse_proxy 127.0.0.1:3000
}
```

```sh
sudo systemctl reload caddy
curl -I https://replab.example.com/
curl -I http://replab.example.com/
```

Caddy obtains and renews certificates automatically once DNS resolves and port 80/443
are reachable. The second command should redirect to HTTPS. If you use nginx or a cloud
load balancer instead, terminate TLS there, forward `Host`, `X-Forwarded-Proto` and
`X-Forwarded-For`, and proxy to `127.0.0.1:3000`.

## 5. Smoke checks

Run these after the first deploy and after every upgrade:

```sh
# Security headers and no-store health response.
curl -sSI https://replab.example.com/ | grep -Ei 'x-frame-options|x-content-type-options|referrer-policy|permissions-policy'
curl -sSI https://replab.example.com/api/health | grep -Ei 'cache-control|content-type'

# Public pages and synthetic demo respond over HTTPS.
curl -fsS -o /dev/null -w '%{http_code}\n' https://replab.example.com/
curl -fsS -o /dev/null -w '%{http_code}\n' https://replab.example.com/demo

# Migrations and seed data exist in PostgreSQL.
docker compose exec -T db psql -U replab -d replab -tAc \
  "select count(*) from information_schema.tables where table_schema='public'"
docker compose exec -T db psql -U replab -d replab -tAc \
  "select count(*) from exercises where owner_id is null"
```

Then create a throwaway account in a browser at `https://replab.example.com/sign-up`,
confirm the welcome page, sign out, sign back in, export JSON from `/settings`, and delete
the throwaway account. Do not use real training data for the smoke account.

## 6. Upgrades, backups and rollback

- **Upgrade:** `git fetch --tags && git checkout <new-tag> && docker compose up -d --build --wait`.
  Migrations are forward-only; take a backup first. Watch `docker compose logs -f app`.
- **Backup:** schedule `pg_dump` with `docker compose exec -T db pg_dump -U replab -d replab --format=custom`
  to off-host storage and test restores periodically (see `self-hosting.md`).
- **Rollback:** check out the previous tag and rebuild. If a forward migration is
  incompatible with the old application code, restore the pre-upgrade dump into a fresh
  volume instead of running the old code against the newer schema.
- **Monitoring:** poll `https://replab.example.com/api/health` from an external monitor
  and alert on non-200 responses, TLS expiry and disk usage on the Docker volume.

## 7. Known operational limits

- Better Auth rate limiting is in-memory and per process. A single Compose app container
  is the supported topology; for multiple app instances put a shared rate limiter at the
  proxy/edge or migrate Better Auth's rate-limit storage to a shared store.
- PGlite is not used in this Compose topology and is not appropriate for public
  multi-request or multi-instance production deployments.
- RepLab does not send email yet, so there is no self-service password reset. Users can
  change settings after signing in or delete their account with password confirmation.
- Session cookies are `Secure` when served from the configured HTTPS origin; do not expose
  the app over plain HTTP except loopback testing.
- The repository license remains unselected pending owner approval.
