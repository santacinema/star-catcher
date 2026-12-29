# Sandbox order API — isolated candidate

The handler `worker/payments/sandbox-order-api.mjs` is not imported by the
published Worker. Instantiation requires enabled=true, a test database and an
injected trusted server-side session verifier. The test verifier is synthetic;
it is not a production authentication implementation.

- POST /sandbox/orders: accepts only sku and idempotencyKey. The server snapshots
  the active RUB catalogue price; no client-supplied identity, price or status.
- GET /sandbox/orders/:orderId: returns only the authenticated user's sandbox
  order, with indistinguishable 404 for other accounts and real-provider orders.
- Exact retries return the original order; conflicting reuse returns 409.
- A single conditional INSERT prevents a second pending/paid order or active
  entitlement for the same user and entitlement. Paid/revoked repurchase is
  intentionally not supported at this stage.
- No HTTP endpoint can confirm payment. Only the pre-existing internal test
  fulfillment helper is exercised by the synthetic test suite.
- Responses are no-store, request bodies are capped at 2 KiB.

Local Node 24 SQLite adapter tests exercise the order API and fulfillment.
Real D1 semantics, OAuth and end-to-end browser integration remain unverified.
Independent review also identified a separate fulfillment replay gap: duplicate
event checks must compare provider/type/payload hash before a real integration.

No migration applied, deployment, provider connection, real money, or game UI changes.
