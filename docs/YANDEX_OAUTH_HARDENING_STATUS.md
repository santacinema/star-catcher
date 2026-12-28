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
- Cloudflare edge rate limiting, bot/abuse controls, and scheduled cleanup are not configured.
- The Content-Length check is only an early rejection when the header is present. It is **not** a strict streaming body-size limit; request bodies still need bounded reading before JSON parsing.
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
