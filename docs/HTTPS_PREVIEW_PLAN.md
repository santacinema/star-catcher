# Separate HTTPS game preview — staging candidate

Do not deploy to production or bind the frontend Worker to any database.
Build with Node 24:
- `node scripts/build-remote-preview-worker.mjs /tmp/remote-preview-worker.mjs`
- `node scripts/build-worker-dashboard.mjs /tmp/sandbox-dashboard-worker.mjs`

Create a separate static Worker named `star-catcher-preview` on the existing workers.dev account. Its pinned origin is `https://star-catcher-preview.santacinema.workers.dev/`. Use the first build output, no secrets and no bindings. It serves only GET/HEAD at the exact root, with no query (the exact benign `?utm_source=chatgpt.com` redirects to the clean root), and has hashed script CSP, no external scripts, backend access only to the isolated sandbox API. Its local storage namespace is `https-cloud-preview-v1:`, distinct from the original, portable and local test games.

Verify the static frontend in a browser before switching API routing. On **star-catcher-sandbox-api** only, check sandbox D1 binding/identity marker then deploy the second build output. Set non-secret `SANDBOX_PREVIEW_ENABLED=true`: requests from GitHub Pages will then be rejected, not added to an allowlist. OAuth stays disabled. On the existing production worker do not make ANY changes.

Run `node scripts/remote-sandbox-smoke.mjs --preview` and seed only sandbox D1. For manual cross-device tests issue different short-lived random sessions for the same synthetic `remote-preview-<16 hex>-a` account; only hashes in D1, raw codes directly to the intended tester. Revoke them after test. No production credentials. Test same-account save, isolate account B, conflict, logout, manual restore plus reload and local data isolation on Android and desktop. No money or live provider sign-in. Safe sync covers only map, best score and graphics; no currency/entitlements transferred from client.

Rollback: disable preview flag (legacy sandbox origin) or roll back sandbox API to verified version aad5625e. Disable/remove the new preview Worker if needed. No production rollback required.


## Deployment checkpoint — 30 December 2026

- Real isolated frontend created as `star-catcher-preview` with zero bindings, no secrets. First game deployment `d24e5cfb`, then exact source-tag redirect fix `eccc7100` (active). Both versions were copied back from the editor and matched the generated files exactly. Final frontend module SHA-256 `54a4f7d0a88b0059ac39146975285584cc71d24d21ef146c0a64d3b53b7d1bd1`, source commit `caa0236f65f345cc6e62a9fe989c2726ef948f93`.
- Actual public [preview](https://star-catcher-preview.santacinema.workers.dev/) returned 200 with hashed CSP and no-store. Browser opened main menu, hangar with nine ships, returned to menu. Actual URL with exact source tag redirected to clean page; all other query strings remain rejected by code and test.
- Sandbox API module source `e7b5715dd494ca24a86f78929aac307d70751479`, SHA-256 `1ae360ef540e3134539eca0a9b79b54983fd87e423b4f0a91c184030ace591ed`, code version `430194b8`, then deployed non-secret `SANDBOX_PREVIEW_ENABLED=true`. `SANDBOX_ENABLED=true` and single sandbox D1 binding (ID cd7385c3-431f-47a2-bc53-14a4b268e8db) confirmed. Editor still reports five known static JS type diagnostics; code and native integration tests succeeded.
- Windows PC real HTTPS smoke `node scripts/remote-sandbox-smoke.mjs --preview`: 401 unauthenticated, 403 foreign Origin, 404 OAuth route; two sessions for test account A shared version 1 (progress 2, best score 321, balanced graphics); account B empty; stale write 409; no active entitlement and spoofed price rejected. All three tokens revoked with 200 and verified 401; exit code 0. No payments, real users or OAuth credentials. Synthetic rows and save remain in sandbox database only.
- Extra real HTTP check: former GitHub Pages Origin 403, preview OPTIONS 204 with exact CORS origin, frontend HEAD 200 and CSP.
- Production game/main/original Worker/original D1 unchanged. Real cross-device browser restore using physical Android phone and real OAuth still outstanding. Preview is playable without sign-in; manual cloud test requires separately issued temporary synthetic codes.
