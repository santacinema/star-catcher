# Live autosave checkpoint — 2027-01-01

## Verified deployment

- Source: `98fc07678b86430631961e6520ce281bdf6bf948` in `feature/universal-accounts-foundation`.
- Frontend Worker: `star-catcher-preview`, active deployment `58005216`.
- API: `star-catcher-sandbox-api`; database: `star-catcher-sandbox-db`. No production or payment changes.
- Verification ran on DESKTOP-NI2B8MP (Windows, Node 24, two independent disposable headless **Yandex Browser** profiles), using real HTTPS and the live sandbox D1.
- The script `scripts/playtest-remote-autosave-yandex.mjs` generates random synthetic accounts and codes in memory. SQL is guarded by the sandbox marker and creates only run-specific accounts/sessions. It prints hashes, not raw credentials. Session codes were revoked or expired; synthetic rows remain isolated for audit. The script does not read the user's browser profile or save. Exit code 0.

| Check | Observed |
|---|---|
| Baseline manual save | Version 1 |
| Real periodic autosave | Version 2 after 12,580 ms, credits 1000, crystals 2000 |
| Second session | Read same complete v2 snapshot from the real API and restored it in independent browser storage |
| Stale write | Session B wrote v3; session A's v2 write conflicted, autosave switched off, v3 preserved |
| Account isolation | After logout and login into synthetic account B, cloud empty, autosave off and disabled |
| Expired session | Server returned 401 after real short session expiry; writing stopped; cloud v1 remained balanced while local graphics stayed high |
| Credential persistence | No raw test session code found in local/session storage; no captured runtime exception |

This was a synthetic session test, not a second OAuth provider login, and not a test of the user's real Poco X6 Pro.

## Follow-up hardening

Within the same branch add an advisory opaque local owner identifier only after an explicit full save, explicit autosave opt-in on an aligned snapshot, or successful restore. A foreign owner prevents enabling autosave; transfer via manual upload requires an additional confirmation. An old unmarked save stays compatible; the marker never grants access and is not a token. Old restore payloads remain readable. Expiry is also checked on focus/visibility changes. The test snapshot and production storage keys are unchanged.

Targeted VM/build tests cover foreign owner even with identical local/cloud data, cancelled transfer, confirmed transfer, valid and malformed restore-owner envelope, existing autosave conflict/expiry, and isolated preview CSP. Live results above apply to 98fc076; targeted tests cover subsequent changes. Real-device transfer and a new provider sign-in still outstanding.
