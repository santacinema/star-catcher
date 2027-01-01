# Additional OAuth providers — isolated mock checkpoint, 2027-01-01

Baseline: `bef16d9440cab5a86db8e3124204551b0f867641`, feature/universal-accounts-foundation, draft PR #48. This is a server-side **mock only** candidate, not an actual provider integration or deployment.

## Implemented

- `worker/sandbox/additional-oauth-candidate.mjs`: isolated injectable adapter contract, no default network implementation, no import from any deployed entrypoint or UI. Explicit mock-only factory option, sandbox and preview flags, global and per-provider mock flags (default off), exact sandbox/preview origins, pinned mock client IDs/redirects and *two* database markers required. Test redirects target the reserved `oauth-mock.invalid` domain, never Google or VK.
- `worker/sandbox/additional-oauth-mock.sql`: test-only fixture schema, not a deployable migration. Existing sandbox users, provider-scoped identities and sessions are reused in local ephemeral D1; isolated states and tickets cannot be redeemed by the deployed Yandex flow.
- Starts bind random state, per-transaction HttpOnly Secure SameSite=Lax cookie, S256 PKCE verifier, Google nonce and independent browser challenge. Callbacks atomically consume matching state (600 s). One-use proof-bound tickets (90 s) are exchanged for short in-memory game sessions (900 s); only token hashes are persisted. Provider access/refresh tokens are not stored or returned.
- Google: actual WebCrypto RS256 signature verification against injected mock JWKS, strict trusted key selection, issuer, exact audience, optional azp, nonce, exp/iat/nbf, opaque sub. Untrusted JWT key references and unsupported algorithms rejected. The narrow validator intentionally rejects multi-audience tokens and enforces a local 600 s max token age/60 s future iat tolerance; it is **not** a production JOSE implementation.
- VK: mock exchange requires code, exact state, device_id, original PKCE verifier, pinned client/redirect. The normalized trusted mock profile ID must match the positive safe integer user_id returned by server-side token exchange. No ID supplied by the browser is accepted as identity. The fixture profile mapping user.user_id is an adapter contract, not a verified VK wire format.
- Identity uniqueness remains (provider, provider_subject). Equal e-mail cannot merge accounts; optional profile data is discarded. Explicit linking requires authenticated start, same still-active exact game session, provider proof, original browser proof and one-time link ticket. Foreign identities are never reassigned. Atomic conditional insert and unique index cover concurrent competing links.

## Local verification

Command (Node v24.24.0, ephemeral native Miniflare D1):
```sh
node --test worker/tests/additional-provider-contracts.test.mjs worker/tests/native/additional-oauth-candidate.test.mjs
```

Final local result: 10 tests passed, 0 failed (3 provider-contract tests and one D1 suite with 6 subtests; each groups multiple assertions). No prior live autosave checks repeated.

| Scenario | Verified |
|---|---|
| Fail-closed isolation | Missing flags/fixture, wrong host/origin/client/redirect, factory off; existing deployed entry rejects both provider routes even if mock flags supplied |
| Google | Real generated RSA test key, altered signature/wrong key/alg/kid, claims, nonce, RFC 7636 S256 vector, duplicate state/code, wrong cookie/provider/PKCE, denial, state/ticket expiry, concurrent callback/exchange replay |
| VK | Missing/wrong device_id, mismatched state/ID, unsafe numeric IDs, malformed/error profile, token error and invalid identity proof |
| Accounts | Stable repeat logins; identical mock emails stay separate; linking in either direction, wrong browser proof, wrong account and second session denied, foreign subject blocked, successful link preserves original user, concurrent link claims produce one owner |
| Sessions | Revocation and expiry during linking, disabled provider and expired link ticket, candidate ticket unusable at deployed exchange |

These are automated HTTP/crypto/local D1 tests, **not** real redirects, browser cookie delivery, provider network responses, account registrations, or the real Poco X6 Pro transfer. No deployed Worker/configuration, production main, payment code, real credentials or saves were touched. GitHub CI runs the existing regression workflows on push.

## Official sources consulted

- Google OpenID Connect: https://developers.google.com/identity/openid-connect/openid-connect (ID token claims, issuer, audience, signature, nonce, sub; use sub not email).
- VK official SDK: https://github.com/VKCOM/vkid-web-sdk (SDK v2.6.1 token, AuthResponse / UserInfoResult and exchangeCode types; code, device_id, verifier/state and client/redirect contract). The exact current registration-specific web exchange protocol is not independently verified. Do not infer it from the SDK or treat the mock as a live protocol.

## Before implementing or enabling real sign-in (separate reviewed change)

Google:
1. Separate web **testing** OAuth client and consent screen, authorized test users, registered exact redirect `https://star-catcher-sandbox-api.santacinema.workers.dev/auth/google/callback`; verify authorized domain and redirect eligibility with the actual Google app. Provide approved client ID and store required client secret only in encrypted sandbox Worker configuration, not chat, source or frontend.
2. Confirm token endpoint/client authentication, registered redirect, PKCE behavior, minimal openid consent, exact official issuer/discovery/JWKS host and key rotation/cache, request timeouts, redaction and audited pinned JOSE implementation. No refresh credential storage. Review claim policy against actual OIDC responses.

VK ID:
1. Separate test App ID, application platform/type and enabled sign-in methods (VK, optionally Mail/Odnoklassniki); ownership and test-user restrictions; allowed website origin plus exact registered redirect `https://star-catcher-sandbox-api.santacinema.workers.dev/auth/vk/callback`. Confirm that the selected app supports the proposed flow.
2. From the actual app's current official integration instructions, record SDK/direct flow choice, authorization endpoint, callback response mode/parameter names, state and device_id semantics, supported S256 PKCE, token endpoint/method/content type/required client authentication and parameters. Determine if a secret is required and where to configure it; never guess or put it in the browser.
3. Confirm expected token state, user_id type/range, bearer token lifetime, minimal scope, trusted profile endpoint/method/authorization and exact immutable profile ID mapping, errors and rate limits. Require matching server-verified identity before exposing a route. No automatic email linking.

Both providers: verify TLS and fixed endpoints, timeouts, abuse/rate controls, CSRF/CORS and cookie delivery in actual Yandex Browser (including independent profile and link flow), popup/same-tab redirects, session revocation and no credential persistence. Review transaction cleanup, unused tickets and recovery/unlink policy before real use. Real login/link buttons remain absent until separately verified. No personal login or registration was needed for this mock stage.
