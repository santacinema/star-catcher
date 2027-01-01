# Wallet, purchase and entitlement ledger — design checkpoint

Date: 2026-12-29  
Branch: `feature/universal-accounts-foundation`  
Status: architecture review only; no migration, route, game code, or deployment change.

## Findings from the current branch

- The Worker candidate currently has Yandex OAuth, short-lived bearer sessions, `/api/me`, and the non-economic `/api/save` routes. Its health response reports Google and VK as not configured. There are no payment, purchase, receipt, entitlement, or wallet routes.
- The repository currently contains only `worker/migrations/0002_auth_rate_limits.sql` and `worker/migrations/0003_player_saves.sql`. The auth tables are represented in SQLite test fixtures, but there is no checked-in baseline migration defining the complete auth schema.
- The current game awards credits and crystals in browser code: `awardCredits(amount)` increments the in-memory balance and queues localStorage persistence; `awardCrystal()` increments the crystal balance and writes it locally. Combo rewards call the client-side credit award path. Store purchases also deduct credits and mutate upgrade state in the browser.
- Therefore, the current game client is the authority for both earning and spending ordinary currency. A hostile client can call or bypass those functions and fabricate values. Moving the submitted balance into D1, or validating only its numeric range, would not make it trustworthy.
- The current premium ship `astralTitan` is a real-money entitlement concept, but no payment provider or receipt-verification integration is present in this branch. A client-owned-skin flag must never grant it.

## Proposed separation of responsibilities

1. **Cloud save:** continue to contain only explicitly allowlisted convenience state. It must not contain authoritative wallet balances, paid purchase claims, or premium entitlements.
2. **Wallet ledger:** make the server the only writer. Record every accepted credit/debit as an append-only transaction. Each row should identify the player, currency (`credits` or `crystals`), signed integer amount, reason/source, a server-generated or verified source reference, a per-player idempotency key, and server timestamp. Enforce uniqueness for `(user_id, idempotency_key)`; retries must return the original result, not apply the transaction twice.
3. **Balance:** expose a server-calculated balance derived from ledger entries (or a transactionally maintained balance projection that can be reconciled against the ledger). Never accept a client-supplied resulting balance. Debits must be atomic, reject insufficient funds, and never permit negative balances.
4. **In-game rewards:** do not credit currency from a client-reported amount, score, combo, or event name. A future reward path needs verifiable server-side evidence: preferably server-authoritative gameplay, or a separately designed signed/validated result protocol with replay prevention and abuse limits. The present browser simulation does not provide that evidence. Until then, earned credits/crystals cannot honestly be called server-authoritative or anti-cheat protected.
5. **In-game purchases:** send a purchase intent (catalog item ID only). The server must load the authoritative price and item rules, atomically debit the appropriate wallet, and write the purchase/upgrade grant in the same logical transaction. Never trust a client price, discount, resulting balance, or ownership array.
6. **Real-money purchases:** verify provider-signed webhook/receipt data server-to-server, validate product/SKU, amount, currency, status and provider transaction identity, and make fulfillment idempotent. Only a verified purchase may create a server-side entitlement for `astralTitan`. The browser must not be able to create or revoke this entitlement.
7. **Account linking:** all wallet and entitlement rows belong to the canonical internal user ID, not provider email or a provider-specific subject. Linking providers must require proof of control of both identities; never auto-merge on matching email.

## Candidate data model (not yet a migration)

- `wallet_ledger`: immutable transaction rows with unique transaction ID and unique `(user_id, idempotency_key)`; currency constrained to `credits|crystals`; non-zero signed integer delta; bounded reason/source fields; server timestamp; optional reference to a verified event or purchase.
- `wallet_balances` (optional projection): one row per `(user_id, currency)`, updated only in the same atomic operation as its ledger row. Periodically reconcile against the ledger; the ledger remains authoritative.
- `store_purchases`: one row per successful in-game catalog purchase, unique by player and idempotency key, with server-resolved catalog item/price/currency and the ledger transaction ID.
- `payment_events`: provider + provider event/transaction ID unique constraint, verified event status and minimal audit fields. Store no raw card data or provider secrets.
- `player_entitlements`: unique `(user_id, entitlement_id)`, granted only by verified payment fulfillment or another explicit server-side grant. The Astral Titan entitlement is separate from ordinary owned skins in cloud save.

All table names and columns above are proposals, not existing schema.

## Decisions and prerequisites before implementation

- Choose a payment provider and confirm its supported webhook/receipt-verification flow before designing payment endpoints. No provider is inferred or selected here.
- Decide whether existing locally accumulated credits/crystals and client-side purchases are intentionally non-portable, or whether there is a one-time migration policy. Importing a client-reported balance as trusted funds would create a fraud path; any grandfathering would need an explicit capped/reviewed policy and must be clearly labelled as unverified.
- Design a trusted gameplay reward mechanism before enabling server wallet credits. The current client-only game loop cannot establish legitimate reward claims.
- Define the authoritative server catalog and purchase IDs/prices before implementing store purchase routes.
- Add a complete baseline schema migration for the existing auth tables before treating migrations as a reproducible fresh-install sequence; current auth tests create those tables directly in their fixtures.

## Required verification before any release

- Migration idempotency and fresh-database bootstrap, foreign keys and uniqueness.
- Concurrent duplicate idempotency requests create exactly one ledger transaction and one grant.
- Concurrent debits cannot overspend; negative balances are impossible.
- Ledger reconciliation matches any balance projection.
- Client-forged balances, prices, rewards, purchase flags and premium ownership are rejected.
- Provider webhook signature, replay, duplicate delivery, refund/chargeback and wrong-SKU cases.
- User/account isolation and provider-linking proof.
- No production D1 migration, Worker deployment, Pages change, or live-game integration without separate explicit approval.

## Current outcome

The safe next step is to agree the reward-verification and legacy-wallet policy, and select a payment provider for real-money purchases. Until those are settled, the current strict cloud-save allowlist should remain unchanged and no wallet/entitlement write endpoint should be added.
