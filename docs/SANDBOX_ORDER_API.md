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
- No HTTP endpoint can confirm payment. Only the internal sandbox fulfillment
  helper is exercised by the synthetic test suite.
- Duplicate event replay is idempotent only when provider, order, event type,
  and payload hash all match; altered replay content is rejected.
- Responses are no-store, request bodies are capped at 2 KiB.

GitHub Actions Node regression run #43 passed on the current candidate commit.
Tests use Node's built-in SQLite with a D1-shaped adapter. This is stronger than
an in-memory map test but does not prove Cloudflare D1 runtime semantics,
production OAuth integration, or browser end-to-end behavior. Those remain
separate acceptance gates.

No migration applied, deployment, provider connection, real money, or game UI changes.
