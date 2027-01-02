# Accounts release checkpoint 12 — earned economy transaction candidate (2027-01-02)

**Isolated, in-memory candidate only; not connected to Worker or game.** Continues achievement v2 candidate `8afc7da`. Do not deploy, migrate a live DB, grant currency, or enable payments. This demonstrates transaction semantics; it is not a trusted gameplay verifier or persistent wallet.

## Existing 11 local game keys

| Storage key suffix (prefix star-catcher-) | Account handling |
| --- | --- |
| galaxy-v1, best, graphics-v1 | Existing v1/v2 non-economic snapshot |
| achievements-v1 | v2 cosmetic IDs and counters; never convert counters into spendable currency |
| credits-v1, crystals-v1 | Earned economy wallet; server-owned amounts |
| shop-v1 | Earned owned/selected ships; premium entitlement must be separate |
| ship-upgrades-v1 | Server-priced special upgrades |
| store-v1, store-runs-v1 | Server-priced permanent, consumable and temporary equipment/remaining runs |
| crystals-migrated-v1 | Device migration marker, not a balance or entitlement |

Original PC local data must be retained. No untrusted v1 local snapshot is automatically imported into the server wallet. A documented, explicitly authorized legacy import policy is needed; no silently trusting browser-set balances or premium ownership.

## Implemented

`worker/release/release-earned-economy.mjs`: isolated server transaction candidate with per-account state, strict allowlist for buy/select/upgrade ship and buy equipment commands, no client balances/prices/subject IDs, no premium Titan grant, server-priced catalog taken from current game (credits 30/60/90/150/220, crystals 75/100, special ability upgrades 150/250/400 crystals). Module prices match current game. Temporary capacity overflow is rejected before charging rather than charging for truncated runs. A compare-and-swap revision prevents stale spends; one operation ID can only represent one exact command; retries return the existing receipt and current state. An internal issued-run contract consumes equipment once and accepts only a separately verified run result once, with cross-account and overflow checks. **The internal trusted reward contract has no verifier and must never be directly exposed as a client endpoint.** Client-side gameplay alone cannot establish trustworthy awards.

`worker/release/tests/release-earned-economy.test.mjs`: five tests passed covering account isolation, rejecting grants, forged prices/subjects/premium, credit and crystal purchases, actual upgrade prices, stale revisions, duplicate operation IDs, insufficient balance, same-run consumption and one reward per run, overflow and returned-state isolation. No code connecting to existing routes added and no user data, payments, secrets, levels, main/public deployment changed.

## Remaining integration gate

1. Build a disposable D1 persistence candidate with per-account CAS and durable receipts atomically committed with balances and inventory. Test real concurrent transactions on disposable D1 (two sessions/spends, replay across worker instances, conflict and restart), authentication/revocation at transaction time. Use an additive isolated migration, never main/production D1.
2. Design a server-issued, verifiable run/award source (cannot rely on the current client-supplied scores or reward amounts). Separate earned currencies from server-controlled paid entitlements; never implement premium ownership by accepting local save fields. Specify explicit legacy/guest import policy and preserve local backup; imported untrusted earned balances must not acquire paid value.
3. Bridge gameplay/shop actions to account-scoped state, disable stale local economic writes in signed-in mode, render authoritative balances, gracefully handle offline/unconfirmed actions, and verify exact PC/phone restore and spending with synthetic profile. Keep test flags disabled until a reviewed bounded test; preserve rollback-compatible v2 reader.
4. Only after full earned progress transfer and remaining provider gates pass, review production readiness with the owner. Real payments remain out of scope.
