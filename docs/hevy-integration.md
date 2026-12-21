# Hevy integration

## Product boundary and approval

RepLab keeps its standalone workout logger. A connected Hevy account is an additional
source of workout history for the same user's private analytics and context records.
RepLab never creates, edits or deletes workouts in Hevy.

Hevy's current developer terms say that OAuth workout import into another tracker and
continuous mirroring require Hevy's approval. RepLab must not expose OAuth sync as
available until the identified RepLab OAuth application and its stated purpose/scopes
have that approval. OAuth setup is therefore opt-in and disabled by default behind
deployment configuration. This is a product-policy gate, not a technical limitation.
The personal API-key flow is a separate alternative and may access only the Hevy
account that generated that key; do not use it as a proxy for other accounts.

Official references checked on 2026-12-21:

- [Hevy Developers](https://developers.hevy.com/)
- [OpenAPI contract](https://developers.hevy.com/openapi.json)
- [Authentication](https://developers.hevy.com/reference/authentication)
- [API reference](https://developers.hevy.com/reference/introduction)
- [Rate limits](https://developers.hevy.com/rate-limits)
- [Developer terms](https://developers.hevy.com/terms)

The site publishes these details beyond the OpenAPI file:

- OAuth authorization-code URL: `https://hevy.com/oauth/authorize`
- Token and refresh URL: `https://hevy.com/api/token`
- Access tokens last one hour; each refresh token is single-use and must be replaced
  immediately with the returned refresh token.
- The OAuth consent scopes needed for read-only syncing are `read-workout`,
  `read-routine`, `read-exercise`, and `read-body-measurement`. Do not request
  modify/write scopes.
- App webhooks are POSTs for saved workouts, signed with HMAC-SHA256 using the OAuth
  app client secret. The endpoint must use the exact raw request body for verification
  and tolerate duplicate deliveries. They do not replace polling for workout edits or
  deletions.
- Workouts are paginated at at most 10 per page; exercise templates, routines, folders
  and body measurements have their own paginated read APIs.
- The published IP limit is 1,000 requests per fixed five-minute window. A 429 has no
  `Retry-After` header, so pause and retry with bounded exponential backoff.

## Ownership and merge rules

- Hevy owns the workout facts for imported sessions: source ID, title, time, exercise
  sequence, set values and source deletion/update events.
- RepLab owns check-ins, notes/context, experiments and analytics. A Hevy refresh may
  replace imported workout facts, but must never overwrite or silently clear a RepLab
  check-in.
- Preserve source IDs and imported/local provenance. Natural-title/time matching is
  not sufficient to deduplicate provider records.
- Never infer missing measurements, RPE, exercise metric conventions, check-ins or
  context. Unknown stays unknown.
- Read-only means no write request to any Hevy endpoint. Local copies of imported
  workouts and routines are read-only; users may make a RepLab-owned copy where the
  existing product supports it.
- User disconnect/deletion removes the encrypted credential and provider-owned copy.
  RepLab-owned context must not be deleted with it.

## Connection and sync lifecycle

1. A user opens Integrations from onboarding/dashboard or Settings.
2. They connect with a personal API key, which is tested server-side against the Hevy
   user-info endpoint before encryption and persistence; or, after the approval gate
   and app credentials are configured, complete OAuth with a random one-time state
   value stored in an HttpOnly, SameSite cookie.
3. Initial sync paginates complete history and related read-only resources, recording
   per-resource progress so a failed run can resume.
4. A sync page is applied atomically and idempotently by `(connection, resource type,
   Hevy ID)`. Existing RepLab check-ins are left intact when a workout changes.
5. Incremental sync consumes Hevy workout change events and refreshes the recent
   workout listing for new sessions. A scheduled sync remains the fallback when the
   user is not in the app. A webhook marks an OAuth connection as needing a sync; it
   does not do a long import in the five-second delivery window.
6. The Integrations screen shows connection type, progress, imported counts, last
   success/error, and manual sync/disconnect/delete controls. Errors must not include
   request headers, API keys, access tokens or refresh tokens.

## Environment and deployment

OAuth is available only when all server-only app credentials, an exact callback origin,
and an explicit approval flag are configured. The callback registered in Hevy must
exactly match:

`<BETTER_AUTH_URL>/api/integrations/hevy/oauth/callback`

The webhook URL configured in the Hevy developer console must be the public HTTPS
`/api/integrations/hevy/webhook` endpoint. A webhook is optional; polling remains
necessary to detect edits/deletions. Keep client secrets, API keys and OAuth tokens out
of `NEXT_PUBLIC_*`, logs, analytics, screenshots and Git. The app must encrypt stored
credentials at rest with a production secret distinct from user-supplied credentials.
Configure a dedicated random `HEVY_CREDENTIAL_ENCRYPTION_KEY` in production; do not
reuse the Hevy client secret or a user API key.

The deployment owner must complete Hevy's approval process before enabling OAuth
mirroring. No approval or live Hevy credentials are present in this repository's
automated-test environment.

## Acceptance checklist

- [ ] OAuth uses exact redirect validation, random state, one-time code exchange,
  single-use refresh rotation and only read scopes; OAuth stays disabled without
  explicit approval/configuration.
- [ ] API keys are verified server-side and never returned, logged or sent to browser
  storage; credentials are encrypted at rest.
- [ ] Initial history and all documented read-only resource types paginate to
  completion; resumed/retried pages do not create duplicates.
- [ ] Workout changes update imported facts only; Hevy deletion events remove the
  imported performance record while preserving separately owned context as designed.
- [ ] 429, network errors, token expiry, malformed/partial API responses and callback
  denial produce actionable redacted errors without corrupting sync progress.
- [ ] Webhook HMAC is checked against raw bytes with timing-safe comparison; duplicates
  are harmless and requests are acknowledged promptly.
- [ ] Manual sync and protected scheduled sync report timestamps, progress and errors.
- [ ] Disconnect revokes access locally, clears credential ciphertext and offers
  explicit imported-data deletion without deleting user-owned context.
- [ ] Tests use synthetic provider fixtures only; no real user exports or API secrets.
