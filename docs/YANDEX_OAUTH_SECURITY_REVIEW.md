# Yandex OAuth candidate — security review

Branch: `feature/universal-accounts-foundation`
Reviewed file: `worker/worker-auth-candidate.js`
Review scope: static review of the candidate only. No live Worker, D1, OAuth client, or browser deployment was changed.

## Overall result

**Not ready for production integration.** The current candidate has a sound basic OAuth state/ticket/session skeleton and useful local tests, but several controls and integration decisions remain open. The findings below are release gates, not claims that the deployed game is vulnerable: this candidate has not been deployed.

## Findings

### HIGH — bearer session token is exposed to browser JavaScript

`POST /api/auth/exchange` returns the long-lived session token in JSON. Any same-origin script running in the game page can read and exfiltrate it if an XSS or compromised dependency occurs. The 30-day lifetime increases the impact.

**Required before game integration:** prefer a server-set `HttpOnly; Secure` session cookie and design the cross-origin cookie/CORS/CSRF model explicitly. If a bearer token must remain, shorten its lifetime, add rotation/re-authentication, keep it only in memory (not localStorage/sessionStorage), and document the residual XSS risk. Do not treat these alternatives as equivalent to HttpOnly protection.

### HIGH — no rate limiting or abuse controls

OAuth start, callback, ticket exchange, and session endpoints have no application-level throttling. The short-lived one-use ticket limits replay, but does not prevent request flooding or repeated provider calls.

**Required before public release:** add per-IP and, where appropriate, per-account throttling at the edge; cap request body sizes; define provider timeout/retry behavior; and monitor abuse without logging codes, tickets, access tokens, or session tokens.

### MEDIUM — OAuth state cookie supports only one in-flight login per browser profile

The fixed `sc_yandex_state` cookie is overwritten when a second Yandex login is started in another tab before the first callback returns. The server-side state rows are independent, but only the most recently written cookie value can pass the callback comparison.

**Recommended fix:** use a short-lived, per-attempt cookie name derived from a validated state identifier, or another robust multi-tab correlation design. Keep the cookie HttpOnly/Secure/SameSite=Lax and clear only the matching attempt cookie. Add a two-tab test.

### MEDIUM — callback provider/network failures are not consistently classified

Network exceptions and invalid JSON from the token/profile endpoints fall through to the generic 500 handler. This avoids leaking details, which is good, but gives the browser no stable failure category and makes operational diagnosis difficult.

**Recommended fix:** catch provider fetch/JSON failures at the provider boundary, map them to fixed non-sensitive error codes, use bounded timeouts, and never include raw provider bodies or credentials in logs or redirects.

### MEDIUM — login ticket is placed in the URL fragment

The fragment is not sent in the HTTP request to the static host, which is preferable to a query parameter, but it is still readable by page JavaScript and can be exposed to any script executing on that page. It must be exchanged immediately and removed from the address bar/history using the History API. The page should not load analytics or unrelated third-party scripts before exchange.

**Required in the game integration:** parse the ticket once, exchange it immediately, then clear the fragment; never log it, persist it, or include it in telemetry. Apply a strict Content Security Policy and minimize third-party script execution.

### MEDIUM — state validation and callback inputs need explicit size limits

The callback accepts arbitrary-length `state` before hashing it. The authorization code has a 4096-character cap, but state does not. This is not an authentication bypass by itself, but is unnecessary input exposure.

**Recommended fix:** require the exact expected state length/hex format before hashing, reject duplicate or malformed callback parameters, and test missing, oversized, and repeated parameters.

### LOW — OAuth state nonce column is not used

The reviewed schema includes `nonce_hash`, but the current Yandex flow does not populate or validate it. Yandex's state + HttpOnly cookie is the correlation mechanism currently used. Remove the unused column from a future schema only if no other provider flow needs it; otherwise document provider-specific use.

### LOW — operational cleanup is not implemented

Expired `oauth_states` and `login_tickets` rows, plus old/revoked sessions, are not periodically purged. Expiry checks prevent their use, but rows accumulate.

**Recommended fix:** add a scheduled cleanup task after deployment architecture is agreed; retain only the minimum audit data needed.

## Existing positive controls

- Random state and ticket values use Web Crypto; only SHA-256 hashes are stored.
- OAuth state is tied to a Secure, HttpOnly, SameSite=Lax cookie and consumed once.
- Login tickets are short-lived and consumed once.
- Session tokens are random; only their hashes are stored in D1.
- Session expiry and revocation are checked server-side.
- Provider identities are unique by provider + provider subject; email is not used to auto-merge accounts.
- CORS is restricted to the game origin, and the exchange/logout routes require that origin.
- Local mocked, SQLite-backed, edge-case, and concurrent-first-login tests have passed.

## Next safe engineering sequence

1. Decide and implement the browser session model (prefer HttpOnly cookie) before connecting the game UI.
2. Harden multi-tab state correlation, callback input bounds, provider error handling, request limits, and rate limiting.
3. Add focused regression tests for the above findings.
4. Only then create a disposable Cloudflare D1 database and run live provider/browser tests. Do not use production D1 for test data.
5. Keep production Worker, production D1, GitHub Pages, and `main` unchanged until separately approved.

## Verification boundary

This is a static code review plus the already recorded local test results. It does not establish real Yandex OAuth success, Cloudflare D1 concurrency behavior, production security, or readiness to deploy.
