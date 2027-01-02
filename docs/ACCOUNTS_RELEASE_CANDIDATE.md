# Accounts release candidate — checkpoint 1 (2027-01-02)

**Not a deployable release yet.** The current public game, its HTML, gameplay,
catalog, storage, Pages configuration and production Worker/D1 are unchanged.
The account client is disabled by default and not imported by the game. The
tests use injected network mocks and synthetic identities; they never send a
request to the actual API.

## Scope / provenance

- Base `main`: `0f99ce55c7572bbdad2b483df4a48f98ecc3291f`.
- Reviewed feature source: `04642d111880ad4ed286aeed318e59ee70359a80`.
- Exact copied non-economic projection and tests: Git blobs
  `d85867080c93ec524fe912390e4526d404dbd7ef` and
  `a41230b621b83c5234d3f26d254d1c381578764b`.
- New release account client adapts the already tested preview pattern without
  test-code login, preview balance/fleet, sandbox routes, VK or payment code.
- Current main catalog matches the six-world/eight-stage save allowlist.
- Cloud imports are limited to completed campaign stages/selected world,
  best score and graphics preference, not verified competitive scores.
  Wallet, crystals, ownership, upgrades, achievements and premium products
  never enter this projection. No automatic application to local storage.

## Proposed backend contract (not yet implemented for the public game)

The final API host is reserved for the production deployment only:
`https://star-catcher-api.santacinema.workers.dev`. The client checks the
exact app origin/path `https://santacinema.github.io/star-catcher/`.
The new release backend and matching client must first be verified on a
separate preview with its own configured exact origin/path/host (never
point a test at live production). Enabling the client requires an explicit
configuration and further integration; setting the flag alone is insufficient.

- `GET /api/auth/providers`: explicit boolean availability for Yandex/Google.
- `GET /auth/{yandex|google}/start?challenge=<sha256>`: unique transaction
  proof; Yandex supports optional explicit chooser. Provider state, nonce,
  PKCE and atomic one-time exchange remain server-enforced.
- Return to the exact app path using fragment-only `auth_ticket`,
  `google_ticket` or `login_error`. No query-string ticket and no token in URL.
- `POST /api/auth/exchange` or `/api/auth/google/exchange`: one-shot ticket +
  browser proof, returns short-lived Bearer token and expiry (seconds).
- `GET /api/me`: authenticated internal UUID, not provider email.
- `GET/PUT /api/save`: exact non-economic schema and versioned CAS writes.
- `POST /api/logout`: revoke current game session.
- Never combine accounts automatically by e-mail; explicit verified linking is
  a separate feature. No credentials in Git, no refresh token in browser.
  Proof is removed before network exchange; bearer is memory-only, max 15 min.
  Scoped save client rejects stale results after logout/switch/expiry.
  A server-side write already in flight cannot be recalled by browser logout;
  backend must enforce session/ownership at write time.

## Evidence

- Focused automated tests: release account client + existing narrow safe-sync.
  Disabled default, wrong path/origin, allowed providers, fresh proof, fragment
  exchange, malformed/replayed/cross-provider/expired proof, invalid session
  and profile, CAS conflict, economic-field rejection, revoked/expired session,
  logout failure, account-switch race including delayed JSON. No actual OAuth.
- Earlier preview tests remain documented in the feature branch's
  `docs/LIVE_AUTOSAVE_CHECKPOINT.md`; not rerun here.
- Browser integration smoke, actual Google/Yandex sign-in in **release** scope,
  D1 migration, live 15-second autosave and real Poco X6 Pro: **not run in this
  checkpoint**. No assertion that this candidate is ready for public release.

## Remaining release gates

1. Independently staged Worker/D1; reuse reviewed Yandex and Google modules,
   exclude VK, payments, fixture routes and full client-authoritative economy.
   Make release endpoint schema/fragment behavior match these tests. Verify
   migrations in disposable D1, fail closed on wrong DB/environment, separate
   credentials, narrow callback allowlists, OAuth claims/nonce/state/PKCE and
   no accidental identity merging. No production config/credentials changed.
2. Build clean account UI without test menus or test ship access. Require
   explicit backup/restore review, mark local owner, read cloud version before
   write, opt in only after deliberate snapshot alignment, stop on conflict,
   logout/account changes and expiry. Preserve all unrelated local keys.
3. Isolated HTTPS: smoke both OAuth flows and synthetic non-economic progress
   on Windows Yandex Browser; real Poco X6 Pro transfer with user's approval
   and test data. Report actual results; verify UI/backups and no data loss.
4. Review privacy notice and provider production consent requirements,
   staged deployment/rollback plan, and explicit release approval.
   Only then deploy/merge. Rollback must preserve existing and cloud saves;
   keep old Pages commit and Worker deployment available. No destructive
   migration. VK remains off pending official support response. Payments off.

## Recorded test run

Home PC DESKTOP-NI2B8MP, Node 24, 14/14 focused tests passed; syntax check passed. git diff --check passed. GitHub Actions workflow was intentionally excluded because the authorized GitHub CLI token lacks workflow scope; CI was not run for this checkpoint. The direct test command is: node --test src/cloud-save/tests/release-account-client.test.mjs src/cloud-save/tests/safe-sync.test.mjs.
