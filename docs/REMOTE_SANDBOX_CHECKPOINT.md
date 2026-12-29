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
