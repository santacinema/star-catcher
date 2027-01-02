# Accounts release checkpoint 7 — isolated OAuth readiness (2027-01-02)

Starting checkpoint: draft PR #49, `389d3e0f5b6e57b67c4ace3369d28953790766eb` and [live stage checkpoint](ACCOUNTS_RELEASE_STAGE_LIVE.md).
Rechecked the GitHub head, local source, exact registered Worker name, sole D1 binding/database identity and the live provider discovery before changes. No credentials were present in this stage. Previously established guest play and other unchanged tests were not repeated.

## Provider registration: owner action required

Use NEW stage-only Web clients. Do not edit old clients, reuse credentials, change the existing project's consent/branding/audience, bypass verification or add permissions to another application. Stop if the registered project cannot support a separate test client without such a change.

| Provider | Exact server redirect URI (no trailing slash) | Requested scope |
|---|---|---|
| Google | `https://star-catcher-release-api.santacinema.workers.dev/auth/google/callback` | `openid` |
| Yandex ID | `https://star-catcher-release-api.santacinema.workers.dev/auth/yandex/callback` | `login:info` |

- [Google Auth Platform clients — existing test project](https://console.cloud.google.com/auth/clients?project=star-catcher-test): choose Create client, Web application, name e.g. "Star Catcher — release preview"; add exactly the Google redirect above. This is a server-side flow, not a Google JavaScript SDK; no new JS origins needed. Check actual consent and access conditions without changing existing settings. No e-mail/profile/refresh access requested; authorization uses explicit account selection.
- [Yandex ID application registration](https://oauth.yandex.ru/client/new/id/): separate user authorization app ("Star Catcher — release preview"), web service, exact Yandex redirect above. Select the minimum identity permission for login/name/surname/sex (`login:info`), not e-mail, phone, avatar or unrelated scopes. The worker uses only verified `id` and `client_id`. If required contact information, moderation, or verification needs owner approval, stop before submission.
- Official requirements: [Google server-side OAuth](https://developers.google.com/identity/protocols/oauth2/web-server), [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect), [Yandex registration](https://yandex.ru/dev/id/doc/ru/register-auth), [Yandex authorization code](https://yandex.ru/dev/id/doc/ru/codes/code-url), [Yandex user info](https://yandex.ru/dev/id/doc/ru/user-information).

## Credential and enablement gate

Separate stage only: `star-catcher-release-api`; `RELEASE_DB` -> `star-catcher-release-preview-db`. Providers must both be false. No real credentials have been created, read or stored as part of this checkpoint.
After separately creating the client, the owner must explicitly approve entry of the new ID and secret into the isolated Cloudflare Worker as **Secret** bindings:

- Google: `RELEASE_GOOGLE_CLIENT_ID`, `RELEASE_GOOGLE_CLIENT_SECRET`.
- Yandex: `RELEASE_YANDEX_CLIENT_ID`, `RELEASE_YANDEX_CLIENT_SECRET`.

Never paste values in chat, source, CLI arguments, screenshots, browser logs, or plaintext files. Do not overwrite any existing pair. Use the Cloudflare dashboard > Workers & Pages > exactly `star-catcher-release-api` > Settings > Variables and Secrets (Secret type). Review exact name and disabled flags before adding the new pair. Do not change flags yet.

Local read-only guard:
```powershell
node scripts/release-oauth-preflight.mjs --config PATH_TO_REVIEWED_STAGE_CONFIG --wrangler PATH_TO_WRANGLER_JS --provider google
```
Replace provider with yandex as appropriate. After an explicitly authorized new pair, add `--expect-installed` to validate names only. It refuses alternate host/entrypoint/binding, unidentified D1, enabled providers, unexpected/partial secret names or an existing target pair before install. It does not retrieve secret values. The test Worker remains publicly reachable in guest mode; provider flags stay off until an approved isolated testing gate is reviewed. Do not assume a provider's test/consent mode restricts all `openid` users.

An optional operator-interactive PowerShell helper `scripts/install-release-oauth-secrets.ps1` is check-only by default and has a separately confirmed `-Install` mode (masked local entry, no command-line values or files, preflight before/after). Syntax parsed with zero errors; the home PC execution policy prevented running the helper, so the actual installer is **not tested**. No execution-policy change or bypass was applied. Prefer the dashboard on this PC. Its bulk secret install must never be attempted with existing keys or without the owner present and explicitly consenting.

## Engineering changes and verified evidence

- Google authorization requests account selection explicitly; existing pinned endpoint, PKCE, nonce, signature and claim checks retained.
- Yandex explicitly requests only `login:info`; optional omitted token scope is accepted, but a returned grant must match exactly. Profile ID/client binding retained.
- Both callback flows reject duplicate or mixed success/error parameters and unexpected issuer, consume valid state atomically once, clear the matching cookie and return fixed error categories without reflecting provider input. Browser-bound ticket and expiration safeguards remain.
- Focused tests on DESKTOP-NI2B8MP (Node 24.22.1): **17 passed, 0 failed, 0 skipped** across Google/Yandex providers, real Miniflare release Worker integration, and preflight guard. Read-only preflight completed for both providers; live discovery off/off and zero stage secret names. PowerShell syntax parser: zero errors.
- Wrangler 4.177.0 dry-run succeeded, bundled isolated API with sole stage D1 and both flags false. Verified the deployment history and absence of secrets again immediately before deploying the exact separate API; version `4374a1b2-606c-4703-8103-44962ee74ef2`. Before/after deployment histories retained locally alongside the reviewed stage configuration. Static game Worker was not redeployed.
- Post-deploy HTTPS smoke: stage preflight passed again (zero secrets, both providers false). Both `/start` and `/callback` routes for each provider returned HTTP 404, without redirect or cookie. No real OAuth exchange or user data write occurred.

Real Google/Yandex login, actual authenticated cloud save on this stage, and Poco X6 Pro transfer still require owner action and dedicated disposable profiles. Do not enable both providers blindly, join accounts by e-mail, change user saves, activate VK or payments, merge main, deploy production, or change levels during this gate.
