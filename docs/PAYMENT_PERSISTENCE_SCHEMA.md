# Payment persistence and sandbox fulfillment — candidate milestone

Date: 2026-12-29
Branch: feature/universal-accounts-foundation

## Scope

The candidate D1 schema in `worker/migrations/0004_payment_sandbox.sql` is paired with an isolated D1-compatible repository helper in `worker/payments/payment-repository.mjs`. Its only operation, `fulfillSandboxPayment`, is intended for explicitly enabled test harnesses and is not imported by the live Worker.

## Atomic sandbox fulfillment

The helper accepts only order ID, unique event ID, and a SHA-256-shaped payload hash. It does not accept a user ID, SKU, entitlement, price, currency, provider, or payment status from the caller. In one D1 `batch()` it:
1. Inserts a unique `sandbox/payment_succeeded` event only for a pending sandbox order.
2. Conditionally marks that order paid.
3. Grants the entitlement from the server-owned order snapshot.

D1 batch atomicity means a constraint failure rolls back all three statements. The helper checks affected-row counts and rejects missing, non-pending, or already-processed orders. Replaying the same event for the same order returns a duplicate result without a second grant; reusing the event ID for another order is rejected.

## Verification

`worker/tests/payment-repository.test.mjs` exercises the helper with a SQLite-backed D1 test adapter and covers successful fulfillment, event replay, cross-order event reuse, missing/cancelled/real-provider orders, already-paid orders, and rollback when entitlement insertion fails.

## Critical boundaries

- This is a sandbox-only candidate, not a real provider integration.
- A real Robokassa/CloudPayments webhook must be independently authenticated: verify signature, merchant, order, amount, currency, and provider status before entering a provider-specific fulfillment path. Browser redirects are never proof of payment.
- Product activation and order creation endpoints are not implemented here.
- The helper is not wired to Worker routes or game UI.
- No production D1 migration, Worker deployment, main-branch change, real payment, credential, or tax-status change was made.
