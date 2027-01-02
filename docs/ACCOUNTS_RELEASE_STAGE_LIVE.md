# Accounts release checkpoint 6 — isolated HTTPS stage live (2027-01-02)

**Separate test environment published, not production.** Game code from
`390038cfad8dccec15cdff5c559e7f9c669e1125` (draft PR #49), with the
dry-run packaging step documented separately. Existing official Pages
game, main, previous preview Worker/D1, level PR #50, real OAuth
registrations/keys, VK, payments, and real saves remain untouched.

## Actual provisioned resources

- Guest-playable isolated game:
  https://star-catcher-release-preview.santacinema.workers.dev/star-catcher/
- Separate API: https://star-catcher-release-api.santacinema.workers.dev
- New D1: `star-catcher-release-preview-db`, bound only as `RELEASE_DB`.

Authenticated Wrangler read-only listing showed two existing D1 databases
and no exact stage name before creation. Both proposed Worker names returned
Cloudflare code 10007 (absent), rechecked immediately before deployment.
Created exactly one new D1, verified a fresh unique ID and zero application
tables, then executed the release-only schema on that verified binding.
Confirmed release identity marker. One initial local config attempt failed
before schema execution (PowerShell automatic regex variable retained a null
UUID); corrected using uniquely verified name/UUID, did not repeat creation.
No existing database received schema changes.

Deployed the two exact new Worker names with workers.dev true, version-preview
URLs false, no custom route and all providers disabled. Verified initial API
disabled result, then deployed only the isolated API with general stage flag
on for discovery and marker checks. Yandex and Google flags still false.
No OAuth credential has been put into this API. Both static and API packages
were dry-run verified before deployment. No subscription/limit changes,
purchases, or production deployment occurred; new resources are within the
documented D1 database-count limit at the time checked.

## Verified live HTTPS (not mock)

- Static canonical game path served HTTP 200; no-slash variant redirects
  to canonical slash. No-store, no-referrer, noindex and frame-ancestors
  protections present. Progress module JavaScript served correctly; mock
  test driver path returns 404; generated temporary Titan unlock is false.
- API before enablement: 404. After enabling stage marker/discovery only:
  exact stage Origin receives 200 and `{"yandex":false,"google":false}`; public
  game Origin receives 403. Unauthenticated save/me return 401; OAuth start
  routes and sandbox test route return 404. The discovery request checks
  the new D1 marker live. A subsequent read-only count query found zero users,
  identities, sessions and saves in the dedicated D1.
- Actual installed Yandex Browser on DESKTOP-NI2B8MP, headless disposable
  profile (not the user's): opened deployed HTTPS page, profile visible,
  both real login buttons disabled with informative message, played as a
  guest via galaxy map, launched level 1 and reached active gameplay.
  No owner marker, no runtime errors; screenshot inspected. Initial smoke
  test harness assumed the play button immediately launched gameplay;
  corrected it to follow the existing map/level UI without changing the game.
  Final smoke passed in 8.20 seconds.
- Evidence: `E:\AI-Projects\star-catcher-live-stage-QA-20270102-final`.
  Live API/app configurations and deployment histories are local, untracked,
  under `%TEMP%\star-catcher-stage-dryrun-20270102-10ddc77a`. Histories include
  initial disabled API version for rollback; no identifiers or credentials
  are stored in Git. Neither previous preview nor production was redeployed.

`node scripts/smoke-release-stage-yandex.mjs NEW_SCREENSHOT_DIRECTORY`
reproduces only the current disabled-provider live guest smoke. It does not
log into a real service or use an existing browser profile.

## Remaining required gate — real OAuth for stage

The deployed provider factories are already bundled but intentionally
disabled. Establish **separate stage** credentials, never edit an old
registered client, redirect or secret in-place. The stage can remain
guest-playable while registrations are pending.

- Google: use existing test project if permitted, create a new Web application
  OAuth client for this stage. Exact backend callback:
  `https://star-catcher-release-api.santacinema.workers.dev/auth/google/callback`.
  The server requests only `openid` and verifies the stable subject, issuer,
  signature, audience, nonce and time constraints. Test consent and account
  access must be verified; do not assume project branding or testing status.
- Yandex: new separate test client, exact callback
  `https://star-catcher-release-api.santacinema.workers.dev/auth/yandex/callback`.
  Review actual app registration permissions for minimum stable ID/profile
  access only; no unnecessary scopes. Verify actual profile client identifier.
- Store new credentials exclusively in the isolated API secret environment
  as `RELEASE_GOOGLE_CLIENT_ID` / `RELEASE_GOOGLE_CLIENT_SECRET` and
  `RELEASE_YANDEX_CLIENT_ID` / `RELEASE_YANDEX_CLIENT_SECRET`, never in the
  chat, source, assets or browser. Enable each provider separately only
  after registration/consent and scope review, verify live with synthetic
  test progress. Actual Google/Yandex OAuth and real authenticated save
  changes in this environment remain **not tested**.
- A real Poco X6 Pro transfer must still be confirmed on-device. There is no
  automatic synchronization of economy, achievements, ships or purchases.
  VK and payments remain disabled; levels deferred. No main/production
  merge before verified stage and release approval.

Rollback stage without deleting D1: use the saved isolated API
`api.stage.local.json` disabled configuration or verified previous isolated
version and turn off providers; do not repoint or modify an old Worker.
Static preview can remain guest-only. No destructive migration/rollback.
