# Browser session architecture for universal accounts

Status: design proposal only; no runtime configuration or deployment changes.
Branch: `feature/universal-accounts-foundation`

## Decision

Use a **same-site, cross-origin** layout under one registrable custom domain:

- Game: `https://game.<CUSTOM_DOMAIN>/`
- Authentication/API Worker: `https://api.<CUSTOM_DOMAIN>/`
- OAuth callbacks: `https://api.<CUSTOM_DOMAIN>/auth/<provider>/callback`

The exact domain is intentionally a placeholder. The project owner must confirm a domain they control before DNS, Cloudflare custom-domain, OAuth-console, or GitHub Pages settings are changed.

Keep the existing GitHub Pages URL and `workers.dev` API as the production system until the custom-domain staging path has been verified. A custom domain for the game can point to GitHub Pages; the API subdomain can be attached to the Cloudflare Worker. Both URLs must use HTTPS and share the same registrable domain.

## Why this layout

The current origins are `https://santacinema.github.io` and `https://star-catcher-api.santacinema.workers.dev`. They are cross-site, not merely cross-origin. Browser third-party-cookie restrictions can block an API session cookie in that layout.

With `game.example.com` and `api.example.com`, the origins remain different (so CORS is still required), but they are same-site under HTTPS. The API can set a host-only HttpOnly cookie that the browser sends on same-site credentialed requests. This avoids exposing the long-lived session bearer token to game JavaScript.

## Cookie and request contract

### OAuth state cookie

- Set by the API host only; omit the `Domain` attribute.
- `Secure; HttpOnly; SameSite=Lax`.
- Short-lived (10 minutes), scoped to the relevant callback path.
- State remains random, hashed in D1, bound to the browser cookie, expiry-checked, and consumed once.

### Authenticated session cookie

- Set by `api.<CUSTOM_DOMAIN>` after one-time login-ticket exchange.
- Host-only: **no** `Domain` attribute.
- `Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000` (30 days).
- Store only a hash of the random session token in D1, as the current candidate already does.
- Never return the raw session token in JSON and never store it in localStorage/sessionStorage.
- Logout revokes the D1 session and clears the cookie with matching Path and attributes.

### Browser API calls

- Every authenticated cross-origin fetch from the game uses `credentials: "include"`.
- API responses use the exact configured game origin in `Access-Control-Allow-Origin`, plus `Access-Control-Allow-Credentials: true` and `Vary: Origin`.
- Never use wildcard origin with credentials.
- Mutating browser endpoints (exchange, logout, save writes, linking actions) require the exact allowed `Origin`, JSON content type where applicable, and server-side authorization. Reject missing or untrusted Origin on browser-only mutations.
- `GET /api/me` validates the cookie session and returns only safe public account details.
- Session cookie is not readable by JavaScript.

## Login flow

1. The game navigates the top-level browser to `https://api.<CUSTOM_DOMAIN>/auth/yandex/start`.
2. The API creates a one-time state row and host-only HttpOnly state cookie, then redirects to the provider.
3. The provider redirects to `https://api.<CUSTOM_DOMAIN>/auth/yandex/callback`.
4. The API validates/consumes state, validates the provider response, resolves the provider identity, and creates a short-lived one-time login ticket.
5. The API redirects to the game with the ticket in the URL fragment (never in the query string, so it is not sent in the HTTP Referer).
6. Game JavaScript reads and immediately removes the fragment, then POSTs the ticket to `https://api.<CUSTOM_DOMAIN>/api/auth/exchange` using `credentials: "include"`.
7. The API consumes the ticket, creates the D1 session, sets the HttpOnly session cookie, and returns only a success response and expiry metadata — no bearer token.
8. The game calls `/api/me` with `credentials: "include"` to confirm the session.

The ticket must be one-use, short-lived, high-entropy, stored only as a hash, and removed from the URL fragment immediately after reading. Do not log ticket values.

## Required Worker changes before staging

1. Replace the hard-coded origin and redirect URI with explicit environment configuration; validate configured origins against an allowlist.
2. Change session issuance from JSON bearer-token response to an HttpOnly cookie response.
3. Change `/api/me` and logout to read the cookie, hash it, and validate/revoke the matching session.
4. Add credentialed CORS for the exact game origin, including OPTIONS behavior; never reflect arbitrary origins.
5. Enforce exact Origin on every browser mutation.
6. Add tests for cookie flags, absence of token in JSON, credentialed CORS, rejected origins, cookie expiry/revocation, and logout clearing.
7. Test on real supported browsers with third-party cookies disabled; verify same-site subdomain cookie behavior on desktop and mobile.
8. Keep OAuth provider redirect URIs exact and update provider console settings only after the staging hostname is chosen.

## Deployment and operational prerequisites

- A domain controlled by the project owner and access to its DNS.
- Cloudflare zone for the chosen domain; API Worker custom domain/route.
- GitHub Pages custom domain for the game, with the required DNS records and HTTPS certificate ready.
- Provider console redirect URI updates for each provider.
- A separate staging hostname and disposable/staging D1 database for end-to-end testing.
- Cron Trigger and migration 0002 applied only in staging first.
- No production cutover until login, logout, session expiry, CORS, OAuth callback, and mobile/desktop browser tests pass.

## Explicit non-goals / safety boundaries

- Do not use `SameSite=None` as a workaround for the existing unrelated `github.io` and `workers.dev` sites.
- Do not share the session cookie with a parent domain using `Domain=<CUSTOM_DOMAIN>`; keep it host-only on the API subdomain.
- Do not store long-lived session tokens in browser storage.
- Do not auto-link provider identities by matching email.
- Do not change DNS, Cloudflare production settings, OAuth application settings, GitHub Pages settings, D1 production data, or deploy a Worker as part of this design step.

## Open prerequisite

The owner must supply/confirm the custom domain they control (for example, a domain already managed in their Cloudflare account). Until then, the architecture and code can be prepared with placeholders, but it cannot be honestly tested end-to-end.
