# Yandex OAuth candidate — verification checklist

Candidate file: `worker/worker-auth-candidate.js`
Branch: `feature/universal-accounts-foundation`

## Completed checks

- [x] Reviewed against the current D1 table/column layout supplied by the project owner.
- [x] JavaScript syntax check with the installed Node.js runtime: `node --check worker-auth-candidate-reviewed.js` completed with no syntax errors.
- [x] State is random, stored hashed, tied to a secure HttpOnly cookie, expiry-checked, and consumed once.
- [x] Provider denial is handled only after state validation/consumption.
- [x] Authorization-code exchange includes the exact configured redirect URI.
- [x] Login ticket is random, hashed, expires after 90 seconds, and is consumed once.
- [x] Session token is random and only its SHA-256 hash is stored.
- [x] Session lookup enforces expiry and revocation; logout revokes.
- [x] No account merge is performed by matching email.
- [x] Malformed cookie percent-encoding is treated as an invalid cookie, not an uncaught decode error.
- [x] Ticket and bearer token formats are length- and character-checked.
- [x] Local mocked smoke test passed with Node.js 24: health, OAuth start, state mismatch, successful mocked callback, identity creation, ticket exchange, ticket replay rejection, session validation, logout revocation, state replay rejection, and disallowed-origin rejection. Test: `worker/tests/yandex-auth-smoke.test.mjs`.
- [x] SQLite-backed compatibility test passed against an in-memory SQLite database using the current D1 table/column layout: OAuth state insert/consume, transactional user+identity batch insert, ticket insert/consume, session insert/read/revoke. Test: `worker/tests/yandex-auth-sqlite.test.mjs`.
- [x] Additional edge-case test passed locally: 13 assertions covering cookie/state mismatch, state replay and expiry, provider denial, token endpoint failure, profile failure/invalid profile, ticket expiry/replay, session expiry, and logout revocation. Test: `worker/tests/yandex-auth-edge-cases.test.mjs`.
- [x] Concurrent first-login test passed locally: two parallel callbacks for the same Yandex subject produced exactly one user and one identity; both login tickets exchanged into sessions for that same user. Test: `worker/tests/yandex-auth-concurrent-login.test.mjs`.

## Not yet verified — mocked smoke test is not a real provider/runtime test

The smoke and edge-case tests use mocked provider responses. The SQLite test executes the worker's SQL statements against a local in-memory SQLite engine with a schema matching the reviewed D1 layout; this is a strong local compatibility check, but not a live Cloudflare D1 test. None of these tests performs a real Yandex OAuth exchange.

## Not yet verified — requires a disposable D1 database and controlled OAuth test app

- [ ] Successful Yandex login end-to-end against the real provider.
- [ ] Live Cloudflare D1 execution and browser CORS/preflight from the published game origin.
- [ ] Stress-test concurrent first login against live Cloudflare D1; the local SQLite concurrency test validates the intended unique-identity recovery path but does not model D1 transaction scheduling.
- [ ] Explicit missing-state and malformed authorization-code cases.

## Security / release gates

- This candidate returns a bearer token to browser JavaScript. Do not connect it to the live game until the client-side token storage/XSS threat model is reviewed. Prefer an HttpOnly cookie session if the cross-origin deployment can support it safely.
- No Google or VK support is included yet.
- No account-linking or cloud-save endpoints are included yet.
- No production D1 migration or Worker deployment has been performed.
- Keep the currently deployed Worker, production D1 data, GitHub Pages site, and `main` unchanged until test results are reviewed and the owner explicitly approves deployment.
