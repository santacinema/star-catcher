# Cloudflare remote sandbox checkpoint — 29 December 2026

A distinct Cloudflare D1 database named `star-catcher-sandbox-db` and a distinct Worker named `star-catcher-sandbox-api` were created via the dashboard. No paid plan upgrade was requested. Existing production resources were not modified.

The sandbox D1 contains the synthetic auth baseline plus migrations 0002, 0003 and 0004. A SELECT against sqlite_master returned exactly the 11 expected application tables. The seed catalog was verified with SELECT: astral_titan, 49900 minor RUB units, active=1. There are no real payments, provider credentials or real user records.

The deployed code is `worker/sandbox/remote-health.mjs`, dashboard version a2a95b66, with binding SANDBOX_DB targeting the separately created sandbox database. It is intentionally read-only and has no auth, order, save or fulfillment routes. All routes except GET /health are rejected.

Actual public HTTPS test:
https://star-catcher-sandbox-api.santacinema.workers.dev/health

Observed response:
```json
{"status":"ok","sandbox":true,"schemaReady":true,"catalogReady":true}
```

The existing Cloudflare production Worker and database, published game and main are unchanged. The full isolated `worker/sandbox-worker.mjs` candidate has not been published; OAuth and user-specific API/browser testing remain pending. Do not copy production credentials or deploy against the production D1. For a future CLI deployment, use a separate config and fill only the sandbox D1 UUID in the example. No CI deployment credential was issued or GitHub integration granted.

## Additional remote SQL verification

Added sandbox-only `sandbox_identity` marker (12th application table, not a credential) and two synthetic users without sessions. The remote D1 console verified that a version-1 save updated once to version 2; a stale version-1 update did not overwrite it; a nonzero update against the second user did not create a save. The second account had NULL save/version. Both rows reported the sandbox marker present. The synthetic rows are deliberately left in this separate test database. No real user records were copied.

Future full deployment through `worker/sandbox/entry.mjs` requires both explicit enablement and the sandbox database marker before touching account tables. The current published health-only script is unchanged; it does not serve account routes. Example Wrangler configs use placeholders; validate the sandbox database UUID independently before deploying.

## Full sandbox HTTPS checkpoint — 29 December 2026

The prior health-only deployment `a2a95b66` was replaced **only on `star-catcher-sandbox-api`**. Confirmed the D1 dashboard showed `star-catcher-sandbox-v1`, two synthetic users and zero sessions before deployment. Worker binding `SANDBOX_DB` pointed to `star-catcher-sandbox-db`, not the live database. Added non-secret flag `SANDBOX_ENABLED=true` (dashboard version `fafdd994`). Published full bundle as active version `aad5625e`.

Bundle source: branch commit `aa62e5dfbd232f4e2071f28a65f2ad94e8a9ecb0`; `node scripts/build-worker-dashboard.mjs sandbox-dashboard-worker.mjs` produces the single module for the dashboard. SHA-256 `d755a871a6ad29498925cf9787efc31e7427ce2cdc0ff01a8e06338c030c1aeb`, 34,726 bytes. Checked syntax, ran the native D1 integration against the bundle, and verified the entire editor content matched before deployment. Dashboard TypeScript checking reported five type-inference diagnostics (TextDecoder ignoreBOM and destructured order API options); runtime checks and actual deployment succeeded. No real OAuth endpoints are exposed by the sandbox entrypoint.

Actual HTTPS checks from the user's Windows PC using `scripts/remote-sandbox-smoke.mjs`:
- GET /health returned `status=ok`, `sandbox=true`, `schemaReady=true`, `catalogReady=true`.
- Anonymous save returns 401, foreign Origin 403, OAuth start 404.
- Two synthetic accounts, three random short-lived sessions; only hashes were seeded in sandbox D1, raw tokens remained in process memory.
- Account A saved progress 2, best score 321 and balanced graphics; second session read the same version 1. Account B had no save. Stale base version rejected with 409.
- Entitlement list was empty and a client-supplied price was rejected with 400. No real payment was initiated, and no order confirmation route was exposed.
- All three sessions revoked with HTTP 200; subsequent /api/me calls returned 401. Smoke exited code 0. Synthetic test users, revoked session rows and one test save remain in isolated D1.

Published production game, `main`, original Worker `star-catcher-api` and original D1 were not modified. The browser cloud UI remains local-only; now prepare a distinct HTTPS frontend and make a real OAuth integration on that origin. No real accounts, provider credentials, payment provider, or production secrets were introduced. To roll back the test API, select prior sandbox version `fafdd994` (health only) in the sandbox deployment panel, or disable `SANDBOX_ENABLED` to fail closed. Do not select any production service with a similar name.
