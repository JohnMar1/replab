# Development log

This file is the persistent handoff for autonomous development sessions. Update it
after each verified milestone and keep the next action explicit.

## 2026-12-21 — Hevy integration takes priority

### Direction and evidence

- The product direction is now Hevy-first personal analytics with standalone logging
  retained as a fallback. This supersedes M12 as the next product milestone and pauses
  the broad UI redesign until the connection and synchronization journey is real.
- Read Hevy's official developer documentation and current OpenAPI contract:
  - https://developers.hevy.com/
  - https://developers.hevy.com/openapi.json
  - https://developers.hevy.com/reference/introduction
- Verified personal API-key auth uses the `api-key` header. OAuth uses
  `https://hevy.com/oauth/authorize`, server-side code exchange at
  `https://hevy.com/api/token`, one-hour access tokens, and single-use refresh tokens.
- Verified documented read APIs include paginated workouts (max 10/page), workout
  update/delete events, exercise templates, routines, routine folders and body
  measurements. Hevy's app webhook reports saved workouts, is HMAC-SHA256 signed with
  the OAuth app secret, and may be delivered more than once.
- Verified Hevy's published limits: 1,000 requests per IP per five-minute fixed window;
  HTTP 429 responses have no `Retry-After` header. Its current developer terms require
  approval for OAuth integrations that import workouts into another tracker or provide
  continuous mirroring. Personal API keys that access only the generating account are
  outside those developer terms.
- A Sonnet 5.5 read-only reviewer was available and independently confirmed the OAuth
  approval gate, server-only encrypted credentials, least-privilege read scopes and
  webhook signature verification.

### Repository state

- Existing UI, weekly-goal and multisource-analytics changes were already uncommitted
  before this phase; preserve them and stage only clearly scoped milestone changes.
- `docs/ui-overhaul.md` and `docs/development-log.md` did not exist at phase start.
- A first Playwright visual-audit attempt built successfully but exceeded its 10-minute
  test timeout because it searched for a routine-start control on the routine editor.
  Correct the flow and split/limit browser capture work before relying on that audit.
- No real Hevy credentials or personal workout exports have been accessed. Integration
  tests must use synthetic fixtures and mocked HTTP responses.

### Hevy milestone checklist

- [ ] Schema: owner-scoped connection, encrypted credentials, sync cursor/status,
  imported source identity, and imported body-measurement/resource storage.
- [ ] OAuth authorization-code flow with state validation, refresh-token rotation and
  approval/configuration gating; personal API-key connection as an alternative.
- [ ] Read-only, idempotent initial import and incremental updates/deletions, covering
  workouts, exercise templates, routines, folders and measurements.
- [ ] Rate-limit-safe pagination/retry, resumable progress, manual sync and a secure
  periodic-sync/webhook fallback.
- [ ] Integrations UI, onboarding entry point, context attachment to imported workouts,
  disconnection and imported-data deletion.
- [ ] Unit/database/API tests with synthetic fixtures; authenticated browser journey;
  lint, typecheck, unit tests, production build and E2E.
- [ ] Independent Sonnet review after the first working integration milestone; evaluate
  findings, fix justified issues and record the result here.
- [ ] Update specification, roadmap, deployment/privacy docs and later resume the
  responsive UI-overhaul checklist.

### Current next action

Implement the owner-scoped database model and secure credential primitives, then build
and test the read-only API client before connecting it to routes or UI.
