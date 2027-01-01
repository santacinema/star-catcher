# Provider-neutral expiry and isolated transfer — 2027-01-01

Source commit `2d577f9b829202adbbd00f0b052d073508580280`, isolated
`feature/universal-accounts-foundation`. Both GitHub Actions runs
53188508470 and 53188503512 passed. No change to production, main,
API deployment, OAuth credentials, payments or user's real progress.

## Changes and targeted tests

- Session-expiry text now tells a player to sign in again using their chosen
  provider, rather than only naming Yandex. Tested Google and Yandex return
  paths: one initial read, no auto-write, disabled save after expiry.
- Extended the existing native Miniflare D1 Google route test with two distinct
  mock Google authorizations of the same synthetic identity, full ten-key
  snapshot upload/restore equivalence, conflict rejection, independent account
  isolation, no premium ship ownership in snapshot, and session revocation.
  Five native tests (including parent) passed; three focused UI tests passed.
- Added a `--transfer-only` mode to the existing headless Yandex Browser live
  playtest, avoiding repetition of the previously verified autosave timer,
  expiry and full account-guard loops.

## Isolated live preview

- Frontend Worker `star-catcher-preview` version
  `c2f54e68-05a5-4290-b3c6-c74881866e03` (rollback:
  `bfed2960-4ceb-432a-948d-b21f873c57c8`). No database bindings.
  Built bundle SHA-256 `D1D8746B3FC2CCBC105133A98458EB55076E8CA072D48C6CE892927DCE5AD217`.
  Live served HTML matched the built HTML byte-for-byte; both provider readiness
  flags true. API version stayed `1c719d88-a1cb-4236-8f62-04eb765e3978`.
- On DESKTOP-NI2B8MP, using two fresh disposable headless Yandex Browser
  profiles, seeded only run-specific synthetic accounts and four temporary
  test-code sessions in `star-catcher-sandbox-db` after checking config UUID
  and sandbox marker. No user's personal browser storage used.
- Observed actual live save version 1 (1000 synthetic stars and 2000 crystals),
  recovered byte-equivalent canonical snapshot in an independent browser after
  explicit restore and re-authentication, left second synthetic account empty,
  no auto-write, no raw test session credential in browser persistent storage
  and no captured browser runtime exception. Test exited 0.
- Final read-only aggregate: sandbox marker correct, synthetic A version 1,
  synthetic B save rows 0, active synthetic sessions 0, real Google full
  progress rows 0. No user save was written or overwritten. Synthetic test rows
  remain isolated for audit.

The native Google-provider test mocks provider assertions; the live synthetic
transfer uses short-lived test codes, not a second actual Google account login.
The actual Google consent and empty cloud read were verified in
`GOOGLE_LIVE_PREVIEW_CHECKPOINT.md`. A real Poco X6 Pro transfer and a real
Google account with a nonempty snapshot in an independent device session
remain pending. No claim of physical phone success.
