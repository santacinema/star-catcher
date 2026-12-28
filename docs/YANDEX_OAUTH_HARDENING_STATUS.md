# Hardened Yandex OAuth candidate — status

Candidate: `worker/worker-auth-hardened-candidate.js`
Branch: `feature/universal-accounts-foundation`

## Changes in this revision

- OAuth state cookies now use a per-attempt cookie name derived from the first 16 hex characters of the random state. This prevents a second login tab from overwriting the first tab's correlation cookie.
- Callback state is required to be exactly 64 hexadecimal characters before hashing.
- Duplicate `state` or duplicate `code` callback parameters are rejected.
- Token and profile provider requests have bounded 8-second timeouts.
- Provider network failures and malformed JSON responses map to fixed, non-sensitive error codes.
- Provider subject length is bounded.
- Login-ticket request bodies with a declared Content-Length above 2 KiB are rejected.
- Candidate was copied to the home PC project folder and passed `node --check` with exit code 0.

## Still open — do not integrate into the game

- The exchange endpoint still returns a bearer token to browser JavaScript. This candidate is **not production-ready**.
- A HttpOnly cookie on the current `workers.dev` API and `github.io` game would be cross-site. Browser third-party-cookie restrictions can block it; do not simply switch to `SameSite=None` and assume it works. A same-site custom domain for the API/game or a separately tested browser session architecture is needed first.
- No edge rate limiting, bot/abuse controls, or scheduled cleanup has been configured.
- The Content-Length check does not replace a streaming body-size limit; request body handling needs a strict bounded read before parsing.
- Existing test files still target the original candidate. The hardened candidate has only passed syntax validation so far; it has not yet passed the full local test suite.
- No real Yandex OAuth, live D1, or browser tests have been run.

## Next validation

1. Adapt and run the existing mocked, SQLite, edge-case, and concurrent-login tests against this separate candidate.
2. Add tests for two simultaneous OAuth starts, duplicate callback parameters, oversized state, provider timeout, and malformed provider JSON.
3. Decide the same-site deployment/session architecture before implementing cookie sessions.
4. Add Cloudflare rate limiting and bounded request-body parsing before any public release.

No deployed Worker, production D1 data, GitHub Pages site, or `main` branch was changed.
