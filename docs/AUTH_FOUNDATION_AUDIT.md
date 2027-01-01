# Universal accounts foundation — audit

Date: 2026-12-28
Target branch: `feature/universal-accounts-foundation`
Source reviewed: local `worker-auth-candidate.js` (304 lines) and D1 schema shown in Screenshot_155.

## Verified D1 schema

- `users(id, created_at, updated_at)`
- `auth_identities(id, user_id, provider, provider_subject, email, created_at)`, unique `(provider, provider_subject)`
- `oauth_states(state_hash, provider, nonce_hash, expires_at, created_at)`; `nonce_hash` is nullable.
- `login_tickets(ticket_hash, user_id, expires_at, created_at)`
- `sessions(id, user_id, token_hash, expires_at, created_at, revoked_at)`; `token_hash` is unique.
- `player_saves(user_id, save_json, version, updated_at)`; JSON defaults to `{}`, version to `1`.

## Candidate Worker review

### Existing useful foundations
- Random state, login tickets, and session tokens are generated with Web Crypto.
- State, ticket, and session tokens are stored as SHA-256 hashes.
- OAuth state is bound to an HttpOnly, Secure, SameSite=Lax cookie and consumed with a conditional DELETE.
- Login tickets are one-time and expire after 90 seconds.
- Session lookup checks expiry and revocation; logout revokes the matching session.
- Account identity uniqueness is enforced by the database and the create path handles a concurrent insert race.
- CORS rejects an explicitly supplied non-application Origin; exchange and logout require the exact application Origin.

### Gaps to close before deployment
1. **No account linking flow.** A new provider identity always creates or finds its own user. Linking another provider to an already authenticated user is not implemented. Do not auto-link by matching email.
2. **No Google or VK provider implementation.** Health currently reports both as false.
3. **No cloud-save endpoints.** `player_saves` exists but the Worker has no authenticated read/write API, schema validation, or optimistic concurrency handling.
4. **No automated tests or deployment verification.** The candidate has not been run against the production D1 database and must remain a candidate.
5. **Session token is returned to browser JavaScript.** This is workable for a bearer-token client but increases impact of XSS. Before frontend integration, choose and document storage policy; prefer an HttpOnly cookie session if the cross-site GitHub Pages/API deployment constraints can be safely handled.
6. **Callback error handling order.** The callback requires `code` before checking provider `error`, so denied consent is reported as invalid state and the stored state may remain until expiry. Handle provider errors after validating and consuming state.
7. **Cookie parsing can throw.** Guard malformed percent-encoding in `getCookie` so malformed input does not become an opaque 500.
8. **Operational hardening.** Add rate limits/abuse controls for OAuth start and ticket exchange, periodic cleanup for expired state/tickets/sessions, and structured server-side diagnostics without logging secrets or raw tokens.

## Safe implementation sequence

1. Keep the current deployed Worker and `main` unchanged.
2. Refactor and test the Yandex-only flow in this feature branch, including callback denial, missing/expired/replayed state, ticket replay, expired/revoked session, and malformed cookie cases.
3. Add authenticated account-link initiation/callback. Require an existing authenticated session and a short-lived, one-time link intent; never link by email alone.
4. Add Google and VK independently with provider-specific signature/issuer/audience/subject validation and exact redirect URI checks.
5. Add cloud-save GET/PUT with strict payload validation, server-controlled account identity, revision/version compare-and-swap, and bounded payload size. Never trust client-supplied currency or progression without server-side rules.
6. Run tests against a disposable/test D1 database, then request approval before any production Worker deployment or schema mutation.

## Deployment status

Not deployed. No production Worker, D1 data, GitHub Pages site, or `main` branch was changed by this audit.
