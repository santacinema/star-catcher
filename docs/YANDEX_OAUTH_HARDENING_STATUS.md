# Hardened Yandex OAuth candidate — status

Candidate: `worker/worker-auth-hardened-candidate.js`
Branch: `feature/universal-accounts-foundation`

## Changes in this revision

- OAuth state cookies use a per-attempt cookie name derived from the random state, avoiding cookie overwrite between simultaneous login tabs.
- Callback state must be exactly 64 hexadecimal characters before hashing.
- Duplicate `state` or duplicate `code` callback parameters are rejected.
- Token and profile provider requests have 8-second abort timeouts.
- Provider network failures and malformed JSON responses map to fixed, non-sensitive error codes.
- Provider subject length is bounded.
- Login-ticket requests declaring Content-Length above 2 KiB are rejected.
- The candidate passed `node --check` locally.

## Local validation completed

The isolated hardened candidate passed all four existing suites without modifying their originals:

- Mock OAuth smoke test.
- SQLite-backed D1-schema compatibility test.
- 13 edge-case assertions.
- Concurrent first-login test: two simultaneous starts/callbacks for the same provider subject created one user and one identity; both tickets exchanged into valid sessions.

An additional test file, `worker/tests/yandex-auth-hardening-extra.test.mjs`, passed 7 assertions for duplicate callback parameters, ensuring rejected duplicate parameters do not consume the valid flow, oversized state, simulated provider timeout mapping, malformed token/profile JSON, and a declared oversized request body.

These are local mocked/SQLite tests only. They do not prove live Yandex, Cloudflare D1, or browser behavior.

## Still open — do not integrate into the game

- The exchange endpoint still returns a bearer token to browser JavaScript. This candidate is **not production-ready**.
- A HttpOnly cookie on the current `workers.dev` API and `github.io` game would be cross-site. Browser third-party-cookie restrictions can block it; do not simply switch to `SameSite=None` and assume it works. A same-site custom domain or another browser-tested session architecture is needed first.
- Cloudflare edge-level rate limiting and additional bot/abuse controls are not configured. Application-level D1 rate limits are implemented below.
- The scheduled cleanup handler is implemented, but a Cloudflare Cron Trigger has not been configured.
- No real Yandex OAuth, live D1, or browser tests have been run.

## Next validation

1. Implement bounded request-body reading and tests for missing/false Content-Length and chunked/streamed oversized bodies.
2. Decide the same-site deployment/session architecture before implementing cookie sessions.
3. Add Cloudflare rate limiting and abuse controls before public release.
4. Only then plan a separately approved staging deployment and real Yandex/browser tests.

No deployed Worker, production D1 data, GitHub Pages site, or `main` branch was changed.

## Bounded request-body parsing — completed

The hardened candidate now reads `POST /api/auth/exchange` JSON through a bounded stream reader with a 2 KiB maximum, rather than calling `request.json()` before checking the header.

- A present Content-Length must be a canonical non-negative integer; invalid values return 400 and declared sizes above 2 KiB return 413 before reading.
- The stream is consumed incrementally and actual bytes are counted, so absent or deliberately understated Content-Length cannot bypass the limit.
- On overflow the reader is cancelled and the endpoint returns 413.
- UTF-8 decoding is fatal and malformed UTF-8/JSON returns 400.
- Stream read failures return a safe 400 response.

Verification on the local Windows 11 home PC (Node.js 24):
- `node --check worker-auth-hardened-candidate.js`: PASS.
- New `yandex-auth-bounded-body.test.mjs`: PASS, 7 assertions covering no Content-Length oversized stream, false low Content-Length, normal streamed request without a length header, malformed JSON, early declared-length rejection, reader cancellation, and successful one-time ticket exchange.
- Existing smoke test: PASS.
- Existing SQLite compatibility test: PASS.
- Existing edge-case suite: PASS, 13 assertions.
- Existing concurrent-login test: PASS.
- Existing hardening-extra suite: PASS, 7 assertions.

The new bounded-body test explicitly imports the hardened candidate. The existing edge/concurrent/extra suites were also run against the local hardened candidate copy using the documented WORKER_CANDIDATE_PATH override where applicable.

Remaining release blockers are unchanged: no live Yandex OAuth or deployed staging test, no live Cloudflare D1 test, browser/client session-token storage remains unsuitable for production until the cross-site session architecture is resolved, and rate limiting/abuse controls plus scheduled cleanup remain outstanding. This candidate has not been deployed and production Worker, D1, GitHub Pages, and main remain untouched.

## Application-level rate limiting and scheduled cleanup — implemented, not deployed

The candidate now uses a D1-backed atomic fixed-window counter. It hashes the Cloudflare-provided `CF-Connecting-IP` together with the route scope; raw IP addresses are not stored.

Configured limits per client IP:
- Yandex OAuth start: 10 requests per 10 minutes.
- Yandex OAuth callback: 20 requests per 10 minutes.
- Login-ticket exchange: 30 requests per 10 minutes.

Exceeded limits return HTTP 429 with a `Retry-After` header. Each route has a separate counter. If the rate-limit table is unavailable, the request fails closed rather than bypassing protection.

Migration added: `worker/migrations/0002_auth_rate_limits.sql`. It creates the counter table and its window index. This migration has **not** been applied to production D1.

The Worker now has a `scheduled` handler that removes:
- expired OAuth states;
- expired one-time login tickets;
- expired sessions;
- sessions revoked more than 7 days ago;
- rate-limit buckets older than 24 hours.

The scheduled handler is not self-scheduling: a Cloudflare Cron Trigger must be configured for the Worker (recommended `0 4 * * *`, daily at 04:00 UTC) after a separately approved staging deployment. No Cron Trigger or deployment has been changed here.

New test: `worker/tests/yandex-auth-rate-limit-cleanup.test.mjs`.
Local Windows 11 / Node.js 24 verification:
- rate-limit/cleanup test: PASS, 4 assertions covering each endpoint's threshold, 429 + Retry-After, expired-record cleanup, and retention of valid/recently revoked records;
- bounded streaming-body test: PASS, 7 assertions;
- SQLite compatibility test: PASS;
- OAuth edge-case suite: PASS, 13 assertions;
- concurrent-login test: PASS;
- hardening-extra suite: PASS, 7 assertions;
- candidate syntax check: PASS.

Test SQLite schemas were updated to include the new rate-limit table. The smoke-test harness has since been adapted to the hardened candidate and its D1 rate-limit statement; the complete local suite now passes.

Before any staging or production use:
1. Apply migration 0002 to a disposable/staging D1 database and run the complete integration suite against it.
2. Configure and verify the Cron Trigger in staging.
3. Validate rate-limit behavior across Cloudflare requests/regions and confirm the platform-provided client-IP header behavior.
4. Address the separate browser session-token storage architecture and remaining provider/browser E2E blockers.

No deployed Worker, production D1 data, GitHub Pages site, Cron Trigger, or `main` branch was changed.


## Full local suite after smoke-harness adaptation — PASS

The smoke test now imports `worker/worker-auth-hardened-candidate.js` directly and its in-memory D1 test double implements the atomic `auth_rate_limits` upsert. This ensures the smoke test exercises the same hardened Worker candidate as the bounded-body and rate-limit tests.

Verified on the home Windows 11 PC with Node.js 24; one combined run completed successfully:

- `node --check worker-auth-hardened-candidate.js`: PASS.
- `yandex-auth-bounded-body.test.mjs`: PASS, 7 assertions.
- `yandex-auth-rate-limit-cleanup.test.mjs`: PASS, 4 assertions.
- `yandex-auth-smoke.test.mjs`: PASS, including health, OAuth start/callback, state mismatch/replay, identity creation, ticket exchange/replay rejection, session validation, logout revocation, and CORS rejection.
- `yandex-auth-sqlite.test.mjs`: PASS, SQLite compatibility for the current D1 SQL/schema.
- `yandex-auth-edge-cases.test.mjs`: PASS, 13 assertions.
- `yandex-auth-concurrent-login.test.mjs`: PASS, concurrent first-login race.
- `yandex-auth-hardening-extra.test.mjs`: PASS, 7 assertions.

All eight checks passed in the same combined run. These remain local tests using mocks and local SQLite; they do not establish live Yandex, Cloudflare D1, cross-region rate-limit, or browser compatibility.

No Worker deployment, D1 migration, Cron Trigger, GitHub Pages change, or `main` branch change was performed. The hardened candidate remains a non-production candidate. The browser session-token architecture and separately approved staging/live verification remain release blockers.
