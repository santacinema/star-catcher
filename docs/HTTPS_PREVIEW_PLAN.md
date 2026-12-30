# Separate HTTPS game preview — staging candidate

Do not deploy to production or bind the frontend Worker to any database.
Build with Node 24:
- `node scripts/build-remote-preview-worker.mjs /tmp/remote-preview-worker.mjs`
- `node scripts/build-worker-dashboard.mjs /tmp/sandbox-dashboard-worker.mjs`

Create a separate static Worker named `star-catcher-preview` on the existing workers.dev account. Its pinned origin is `https://star-catcher-preview.santacinema.workers.dev/`. Use the first build output, no secrets and no bindings. It serves only GET/HEAD at the exact root, with no query, and has hashed script CSP, no external scripts, backend access only to the isolated sandbox API. Its local storage namespace is `https-cloud-preview-v1:`, distinct from the original, portable and local test games.

Verify the static frontend in a browser before switching API routing. On **star-catcher-sandbox-api** only, check sandbox D1 binding/identity marker then deploy the second build output. Set non-secret `SANDBOX_PREVIEW_ENABLED=true`: requests from GitHub Pages will then be rejected, not added to an allowlist. OAuth stays disabled. On the existing production worker do not make ANY changes.

Run `node scripts/remote-sandbox-smoke.mjs --preview` and seed only sandbox D1. For manual cross-device tests issue different short-lived random sessions for the same synthetic `remote-preview-<16 hex>-a` account; only hashes in D1, raw codes directly to the intended tester. Revoke them after test. No production credentials. Test same-account save, isolate account B, conflict, logout, manual restore plus reload and local data isolation on Android and desktop. No money or live provider sign-in. Safe sync covers only map, best score and graphics; no currency/entitlements transferred from client.

Rollback: disable preview flag (legacy sandbox origin) or roll back sandbox API to verified version aad5625e. Disable/remove the new preview Worker if needed. No production rollback required.
