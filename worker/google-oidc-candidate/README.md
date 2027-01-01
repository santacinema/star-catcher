# Google test provider — network/JOSE adapter candidate

2027-01-01. The separate Google Cloud project `star-catcher-test` was created
with External audience. On the authorized home PC, the downloaded web client
configuration matched the project and the exact callback; only the match count
and presence of a nonempty secret were emitted. No client ID/secret values were
copied here, sent to chat/GitHub, or used in the network tests.

This package is not imported by the deployed sandbox Worker, dashboard bundle,
or game frontend. No routes, actual OAuth keys, Cloudflare config, D1, or
production were changed. VK remains mock-only.

The adapter builds a fixed HTTPS authorization request with state, nonce, S256
challenge, and openid scope. It exchanges a code only at the fixed Google token
endpoint, verifies ID tokens with pinned JOSE 6.3.1 and Google JWKS, rejects
redirects and untrusted key references, bounds network response sizes and
timeouts, and returns only a verified immutable subject. It requires the caller
to enforce the sandbox flags, marker, rate controls and atomic browser-bound
state and ticket transaction. It doesn't create accounts, issue sessions, or
implement account linking. It uses no real credentials in tests.

Run:
```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

Local test result (Windows home PC, Node 24): four grouped test cases passed,
zero failed. Tests used generated RSA keys, actual JOSE signature verification,
injected HTTP responses, denied/invalid claims and signatures, key handling,
transport failures and response limits. The existing mock checkpoint remains
separate. No real provider sign-in or phone verification is claimed.

Official references:
- https://developers.google.com/identity/openid-connect/openid-connect
- https://developers.google.com/identity/openid-connect/reference
- https://developers.google.com/identity/protocols/oauth2/web-server
- https://github.com/panva/jose/blob/main/docs/jwks/remote/functions/createRemoteJWKSet.md

Before live testing: verify External/Testing and the intended test user; confirm
registered callback; wire the adapter into an independently guarded sandbox
route with one-use persisted PKCE/nonce, rate limits, compatible one-use login
ticket, and the existing shared save/session contract. Review the dependency,
bundle and exact trusted JWKS discovery URL/cache against provider guidance,
and test route isolation, attack cases, concurrency and failure before enabling
the separate flag. Only then configure real secret directly in the isolated
Worker's encrypted secret storage, never in source or logs. Keep linking and
production off until separately verified.

The new test command is local-only until a separately authorized CI change;
GitHub rejected the unpublished workflow file because the existing OAuth token
lacks workflow scope. No broader scope was requested. Existing regression CI
remains unchanged.
