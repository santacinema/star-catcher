# Yandex ID on isolated HTTPS preview

Frontend and API use the same test hosts already deployed. No production config or application changes.

- Register a separate web application in Yandex OAuth for this test (do not reuse production credentials). Redirect URI exactly `https://star-catcher-sandbox-api.santacinema.workers.dev/auth/yandex/callback`. Request only minimal identity information, not email, phone or other optional access. The sandbox stores only the provider subject and generated internal user ID, not email or provider tokens.
- Deploy the deterministic API and frontend bundles from this branch. OAuth remains 404/disabled unless all conditions hold: sandbox database identity marker, sandbox flag, preview origin flag, exact public sandbox API host, explicit `SANDBOX_YANDEX_ENABLED=true` and separate settings `SANDBOX_YANDEX_CLIENT_ID` and `SANDBOX_YANDEX_CLIENT_SECRET`.
- Enter the client secret directly as an encrypted Cloudflare Worker secret, not source, GitHub, chat, logs or plaintext variable. Client ID is a non-secret variable. Never activate until application registration and its redirect/settings are verified. No paid services, payments or production secrets.
- The browser stores a random one-time redirect verifier in sessionStorage (not a session/access token). Only its hash is sent to start; the callback binds the one-use login ticket to this challenge. The verifier and URL fragment are removed before exchange, wrong verifier/replayed ticket fail. The session token lives only in memory (15 minutes); no provider refresh token. Closing or reloading the page requires sign-in again.
- The new Yandex button is enabled only when the isolated API reports ready. Guest/test-code access remains available. A login does not copy local balance, inventory, entitlement or wallet values; current safe progress sync stays explicit.

Native D1 integration uses a synthetic Yandex response, tests same subject -> same internal user, wrong verifier/replay rejection, no email persistence, CORS & disabled state. It is not a real provider sign-in. Real provider login awaits an independent Yandex app registration and activation.


## Actual deployment checkpoint — 30 December 2026

Source commit `869fd6d5e47f78dec39bca81ccba8ab62a4846d3`. Local Node/native D1 suite: 72 passed, 0 failed. Sandbox API active version `012fafba`, bundle SHA-256 `05258b073ec0ef5190e7cbe1f2c9ee4e4cba469cbb3503e860ac66b34ca63ea3`. Preview active version `6eccde2c`, bundle SHA-256 `53b3e4a57d849d148f70fd3170fd9b80bfcad2789eac6e9d7fbce18102ff1281`. Both copied back from Cloudflare editor and matched the generated files exactly. Browser verified public preview opens and the Yandex ID button shows disabled with "Вход через Яндекс пока не активирован." Status endpoint is working. Provider app registration NOT done, no credentials added, no real provider login or storage of real user records. Production main and production API unchanged. Yandex OAuth portal requests owner sign-in; user must authenticate securely before continuing.
