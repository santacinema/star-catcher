# Payment persistence schema — candidate milestone

Date: 2026-12-29
Branch: feature/universal-accounts-foundation

## Scope

Added candidate migration worker/migrations/0004_payment_sandbox.sql and SQLite tests worker/tests/payment-schema.test.mjs. These files are branch-only. The migration is exercised against a fresh in-memory SQLite database with a minimal users fixture. It is not applied to any D1 database and is not wired into the live Worker.

## Tables

- payment_products: server-owned SKU, entitlement ID, integer minor-unit RUB price, and inactive-by-default switch. The 49900 value is illustrative test pricing.
- payment_orders: account-bound pending order with immutable price/currency snapshot, unique per-user idempotency key, provider reference, and lifecycle timestamps.
- payment_events: unique provider event ID to prevent replay/duplicate fulfillment.
- player_entitlements: account-bound ownership linked to a unique source order.

Foreign keys, unique constraints, state checks, positive price checks, and RUB-only catalog currency are enforced by SQLite.

## Deliberate non-goals

This schema does not yet implement a repository, Worker HTTP endpoints, a fake webhook verifier, refunds/chargebacks workflow, transaction orchestration, product activation, or game UI. The test-only in-memory PurchaseSandbox is not connected to this schema. No client can grant an entitlement through this migration alone.

Before implementing a sandbox repository, define one atomic transaction that verifies the order is pending; inserts a unique sandbox event; updates the order to paid; inserts the entitlement; and rolls back all operations if any step fails. A real provider integration must verify the provider signature and independently validate merchant/order/amount/currency/status before the same fulfillment transaction. Never trust a browser redirect as payment proof.

The live Worker must later expose entitlements only after server-side session authentication. Do not put premium ownership back into client-writable cloud-save fields.

## Safety boundary

- No production D1 migration.
- No Worker deployment.
- No main or published-game changes.
- No real payments or payment credentials.
- No tax-status or registration changes.