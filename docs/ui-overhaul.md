# Product UI overhaul checklist

The Hevy integration is the current top-priority product milestone. This checklist is
preserved for the full-app responsive and accessibility pass that follows it; existing
uncommitted UI work is not considered finished visual QA.

## Audit and baseline

- [ ] Enumerate every public, authenticated, demo and error route, plus primary user
  flows and shared components.
- [ ] Capture and inspect Playwright screenshots in light and dark themes at 360, 390,
  430, 768, 1024, 1440 and 1920px.
- [ ] Fix the current UI-audit test's routine-start route assumption and keep each
  browser run within a practical timeout.
- [ ] Record findings and priority in the development log without staging unrelated work.

## Feature work and interaction quality

- [ ] Active workout, check-in sheet, timer, routine builder, history and experiment
  create/edit/results flows reviewed for clarity, reachability and no data loss.
- [ ] Integrations status, connecting, syncing, retry, error, disconnect and imported
  workout context flows reviewed across phone and desktop.
- [ ] Empty, loading, error, offline, success and destructive-confirmation states are
  meaningful and accessible; no decorative or misleading analytics.
- [ ] Preserve unknown values, user-owned context, explicit consent and all existing
  analytics safeguards.

## Verification

- [ ] Critical journeys, touch targets, persistence/recovery and accessibility covered
  by Playwright and automated tests.
- [ ] No horizontal overflow or clipped content at the target viewport matrix.
- [ ] Lint, typecheck, unit tests, production build and E2E pass.
- [ ] Review actual screenshots, fix findings and recapture before declaring complete.
- [ ] Create scoped milestone commits that do not absorb pre-existing user changes.
