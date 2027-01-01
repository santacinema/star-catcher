# Local cloud-save game preview

Developer-only, loopback HTTP harness. It never uses a remote D1, OAuth provider, payment route, or the published game. The existing offline fleet preview and production game remain unchanged.

## Run (Node 24)

```sh
npm install --no-save --no-package-lock --ignore-scripts miniflare@5.20261217.1
node scripts/run-local-cloud-preview.mjs
```

Open the printed `http://127.0.0.1:<port>` URL. The process prints three randomly generated synthetic test codes, valid for 30 minutes. `pc` and `phone` belong to the same test account; `other` is a different account. Use two separate browser profiles on the same PC. The `phone` label represents a second session, not a physical phone: the server is deliberately bound to loopback and must not be exposed outside it. Stop with Ctrl+C; the D1 database is ephemeral. Do not enter real provider passwords. The codes are for this local run only, not for online authentication.

In the main menu open **ЛОКАЛЬНЫЙ ТЕСТ · облачные сохранения**. Enter a test code, check the current cloud version, then explicitly save local progress or restore the downloaded version. A restore confirms and reloads the game; the token is kept in memory only and is lost on reload. On conflict, re-read before explicitly confirming a new write. The restore staging/backup is limited to map, best score and graphics. Currency, inventory and premium entitlements stay local and are deliberately excluded. All ships remain available for the test. The loopback server rejects foreign Origin/Host, requires a custom header for API calls, serves no CORS headers and has no payment routes.

## Checks

`node --test src/cloud-save/tests/*.test.mjs` verifies client and portable build behavior. `node --test worker/tests/native/local-cloud-preview.test.mjs` exercises actual local HTTP with an ephemeral native D1, including two sessions of one account, a distinct account, version conflict and revocation. On Windows/Yandex, `node scripts/playtest-local-cloud-yandex.mjs` checks the actual local game interface in separate browser profiles: account A uploads map progress 2, best score 321 and balanced graphics; second session reads version 1 and restores best score 321. The run on the user’s Windows PC passed on 29 December 2026 after the Windows line-ending fix. The test verifies no session code in localStorage/sessionStorage. It is an automated browser smoke test, not a physical phone test. Remote Worker remains health-only; this is not production or cross-device public deployment.
