# Accounts release checkpoint 4 — guarded restore and opt-in autosave (2027-01-02)

**Isolated candidate, not deployed.** Continues draft PR #49 at parent
`309f0f066c62254d25dd325e73e73c71b69d43e7`. The current public game, its HTML,
main, level/content PR #50, live preview, production Worker/D1, credentials,
payments, VK and real player data remain unchanged.

## Changes

- After explicitly reading and comparing local/cloud snapshots, the player
  chooses restore or send local to cloud and confirms the replacement. No
  automatic account association by email or on login. A local owner marker is
  claimed before an explicit upload; another account may not upload that
  owner's data even if its cloud is empty. Explicit restoration of the new
  account's cloud snapshot backs up the old local data first and switches
  ownership. An uncertain upload outcome keeps the conservative owner claim.
- Restore validates the reviewed runtime snapshot and re-reads the exact
  cloud version before writing. Make a local downloadable last backup of raw
  three-key storage, current in-memory snapshot, original owner and date
  before mutation. The backup is shown only to the original owner (or the
  claimant of formerly unowned data). No access tokens are stored. Restore
  writes a recovery journal before changing any progress, checks all writes,
  and rolls back on error. If rollback fails the journal remains and writes
  stop; next exclusive preview runtime attempts deterministic recovery before
  game initialization. This is crash recovery, not a fully atomic database.
- The builder injects a preview-only in-closure bridge. Updates best score,
  galaxy progress and graphics in game memory as well as validated local
  storage. No naive restore/reload. An exclusive Web Lock protects the
  generated game for its document lifetime; a duplicate tab receives a
  close-other-tab/reload message before initializing gameplay. Unsupported
  locking allows guest/read-only only, unless a recovery journal requires
  exclusive access. A legacy winner-achievement migration prevents restoring
  fewer than five completed stages for that specific local state; do not
  silently modify achievements or their existing migration.
- Manual save and per-session opt-in autosave are available only after
  alignment (explicit restore or upload). The real timer runs every 15
  seconds after opt-in and uploads only a changed non-economic projection.
  Unchanged snapshots are skipped; one in-flight write at a time; CAS
  versions checked. Conflict, request failure, local-owner change, separate-tab
  storage change, session expiry or logout stop syncing, without auto retry.
  Reading/comparing again also stops autosave until explicit alignment.
- Only completed stages/selected world, best score and graphics are covered.
  Currency, crystals, achievements, ships, inventory, upgrades and purchases
  are not synced. Best score is not a trusted competitive leaderboard value.
  Root index stays untouched; only generated build is normalized for CRLF/LF.
  Real account UI activation still requires the exact reserved preview host.

## Evidence

On DESKTOP-NI2B8MP, using local Node 24 and installed Yandex Browser with
temporary, **synthetic** accounts and a loopback mock cloud CAS service:

- 9/9 coordinator tests and 2/2 focused preview-build tests passed (11 total).
  Includes unchanged snapshot, explicit owner claim, foreign owner, restoration,
  backup and rollback errors, recovery journal, stale local/cloud comparison,
  conflict/no retry, delayed session invalidation, one writer, external
  storage change, no lock and legacy migration guard.
- Final browser test exited 0 in 21.06 s; mock Yandex and Google return flow,
  default-hidden UI, Titan test access disabled, read-only comparison,
  empty cloud, failure, expiry/logout, Escape/focus, restored actual game
  runtime from 5/8 stages and record 789 to 4/8 and 456 while preserving
  synthetic credits 112. The latest backup retained 789.
- Explicitly opted in to real 15-second timer. Synthetic runtime then changed
  to stages 6/8 and record 987. Verified no early upload in first 2.2 s, one
  upload at >=14 s measured from activation (timer configured at 15000 ms),
  then independent browser profile with fresh local state read the same
  6/8 and record 987 from the loopback mock server. Google account could
  neither upload those device records nor export the prior owner's backup.
  The original local score remained 987 through navigation, with no economic
  writes. Verified a second same-profile tab could not initialize gameplay,
  and the 390x844 modal actually scrolled. Zero runtime errors.
- Screenshot folder: `E:\AI-Projects\star-catcher-release-sync-QA-20270102-final`.
  Earlier screenshot pass visually inspected mobile comparison/restored/
  autosave and independent desktop profile; final scroll and isolation checks
  succeeded after scrollbar/backup-access adjustments.
- Do not interpret these tests as Internet OAuth, actual release D1 access,
  transfer on real Poco X6 Pro, or deployed public functionality. No real
  account, data, provider credentials or existing user's save was touched.

Targeted reproduction from repository root:

```sh
node --test src/cloud-save/tests/release-progress.test.mjs src/cloud-save/tests/release-ui-build.test.mjs
node scripts/playtest-release-ui-yandex.mjs NEW_SCREENSHOT_DIRECTORY
```

Set YANDEX_BROWSER_PATH to the installed Yandex executable if needed. The
fixture is local-only; its mock driver and mock CAS store are not in the build.

## Next gate

Prepare dedicated release preview Worker/D1 with exact isolated host allowlists
and separate provider credentials, initially disabled. Check migration/marker,
deployment rollback and static asset serving, then verify actual HTTPS
Yandex/Google, isolated D1, and actual Poco X6 Pro with explicit synthetic
profile. Credentials are not in Git; any required personal login or separate
registration is a user step. Do not merge/deploy production or enable payments
before approval and verified staging. VK waits for support; campaign levels
remain deferred.
