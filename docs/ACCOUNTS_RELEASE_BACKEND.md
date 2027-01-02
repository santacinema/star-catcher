# Accounts release checkpoint 2 — isolated backend candidate (2027-01-02)

**Not deployed.** Continues PR #49, parent `d00b57554aa2ab0f4c17b3a4993429071c7ea5af`.
No production Worker, D1, OAuth keys, public HTML, game mechanics, inventory, wallet,
test fleet, VK integration or payments were changed. No cloud data was read or written.

## Scope

- Dedicated, proposed (not created) preview pair:
  - App `https://star-catcher-release-preview.santacinema.workers.dev/star-catcher/`
  - API `https://star-catcher-release-api.santacinema.workers.dev`
- The entry in `worker/release/entry.mjs` accepts this API host only. It also
  requires RELEASE_ENABLED=true, RELEASE_DB and unique release schema marker.
  Reject DB/SANDBOX_DB aliases, unknown routes, wrong origins. No deployment
  configuration or credentials included. Never run schema.sql against existing D1.
- Providers separately disabled unless RELEASE_YANDEX_ENABLED / RELEASE_GOOGLE_ENABLED
  are explicitly true AND their own RELEASE_*_CLIENT_ID and CLIENT_SECRET are
  valid. Existing preview and production credentials are not used.
- Shared OAuth transaction flow: state + separate HttpOnly browser cookie,
  S256 PKCE, Google nonce, provider/client-specific atomic consume, short
  browser-proof-bound one-time ticket; create an internal UUID only when the
  ticket is redeemed. OAuth providers' email and token data never enter D1;
  no auto-linking (including identical provider subjects across providers).
- Reviewed Google JOSE adapter from feature `04642d1`, source blob
  `398ce2348f90851a006181c45ed78a582f9dee46`: fixed release callback only,
  otherwise retains signature, pinned JWKS, nonce, issuer/audience/expiry
  checks. Dependency jose pinned to the same 6.3.1.
- New Yandex server exchange verifies the returned profile's client_id and
  stable id and discards access token after profile retrieval. PKCE per official
  [code URL documentation](https://yandex.ru/dev/id/doc/ru/codes/code-url);
  [profile documentation](https://yandex.ru/dev/id/doc/ru/user-information).
  A future dedicated consent registration must restrict permitted scopes.
- Separate memory-only release client profile using fixed matching app/API URLs,
  per-environment browser proof keys; remains disabled and not imported by the game.
- Shared narrow projection validates both server and client. D1 CAS write
  checks active session in the atomic SQL itself, including after body parsing.
  No wallet, crystals, ownership, upgrades, achievements or purchase uploads.
  Conflict is not retried automatically.

## Evidence and how to repeat

Local isolated runtime: node 24, Miniflare 5.20261217.1, disposable native D1
(no deployment). 22/22 focused tests passed (including the D1 parent test):
wrong host/origin/marker/flags, excluded routes, PKCE/nonces, duplicate callbacks
and concurrent ticket exchange, cross-provider separation, invalid provider
proof and expiry/rotation, actual client/server mock flow, two independent
sessions and same save, CAS conflict, unsafe wallet rejection, logout/expiry,
revocation during a streamed save body. Yandex transport and prior affected
client regression tests passed. No actual provider requests were made.

From worker/release: npm ci --ignore-scripts --no-audit --no-fund; npm test.
Do not rerun prior live preview checks without a reason.

## Next gates

- Build the minimal clean account UI, explicit owner-safe backup/restore and
  opt-in 15-second autosave. Keep the public game unchanged.
- Create dedicated staging Worker/D1 and new OAuth redirect registrations only
  after reviewing exact names and permissions; no real keys in Git. Neither
  proposed hostname has been created or tested here.
- Run Yandex Browser real HTTPS stage checks with synthetic data; complete two
  provider logins and actual Poco X6 Pro transfer separately. Actual device,
  Internet provider login and cloud migration not tested in this checkpoint.
- Review privacy/disclosure, migration and rollback before explicit main and
  production approval. VK waits for support; payments remain off.

## Home PC result

DESKTOP-NI2B8MP, Node 24, dependencies installed from existing npm cache offline (no new package download). Syntax checks passed. npm test completed: 26 tests passed, zero failed, including real JOSE RSA signature verification with synthetic signed JWTs plus native disposable D1. No browser, real provider credentials, real accounts or production data used.
