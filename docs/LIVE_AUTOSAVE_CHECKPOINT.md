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

## Published account guard and focused live test

Commit `fb248d6db7b455c45f1aafb23b650243232428fa`, frontend version `ff27ccfa`. Both GitHub Actions runs 53147723181 and 53147728706 completed successfully.
On the home PC, the focused `--account-guard` run against the published HTTPS preview used fresh disposable identities and a separate headless Yandex profile. Observed: cancelled cross-account transfer left the second cloud empty; explicit two-step transfer wrote the new account only; matching snapshots did not enable auto-write for the previous owner; explicit restore reassigned the local owner and left autosave opt-in. Exit code 0; no runtime exceptions. No phone or real account data used.

## Yandex account chooser

The isolated start endpoint accepts exactly one optional `choose=1` parameter and adds the official `force_confirm=yes` to the Yandex authorize URL only in sandbox preview mode. Ordinary sign-in remains unchanged. The UI offers a separate account-choice action; for an active session it confirms, flushes local data, pauses automatic saves, revokes the existing game session and starts a fresh browser-bound OAuth transaction. Targeted client, UI, and native D1 tests passed. Actual account selection requires the real user's Yandex login later, so a provider redirect check alone does not establish a successful new real-user sign-in. No provider secrets changed.
