import test from "node:test";
import assert from "node:assert/strict";
import { PurchaseSandbox, SANDBOX_CATALOG } from "../payments/purchase-sandbox.mjs";

function sandbox() {
  return new PurchaseSandbox({ enabled: true });
}

test("sandbox cannot be enabled implicitly", () => {
  assert.throws(() => new PurchaseSandbox(), /explicitly enabled/);
});

test("catalog price is server-owned and order starts pending", () => {
  const store = sandbox();
  const order = store.createOrder({ userId: "player-1", sku: "astral_titan", idempotencyKey: "checkout-1" });
  assert.equal(order.amountMinor, SANDBOX_CATALOG.astral_titan.amountMinor);
  assert.equal(order.currency, "RUB");
  assert.equal(order.status, "pending");
  assert.deepEqual(store.getEntitlements("player-1"), []);
});

test("client cannot submit or override a price", () => {
  const store = sandbox();
  assert.throws(() => store.createOrder({
    userId: "player-1", sku: "astral_titan", idempotencyKey: "checkout-2", amountMinor: 1
  }), /Unexpected order fields/);
});

test("unknown products are rejected", () => {
  const store = sandbox();
  assert.throws(() => store.createOrder({ userId: "player-1", sku: "free_titan", idempotencyKey: "checkout-3" }), /Unknown product/);
});

test("same idempotency key returns the same order", () => {
  const store = sandbox();
  const first = store.createOrder({ userId: "player-1", sku: "astral_titan", idempotencyKey: "same-key" });
  const second = store.createOrder({ userId: "player-1", sku: "astral_titan", idempotencyKey: "same-key" });
  assert.equal(second.orderId, first.orderId);
});

test("entitlement is granted only after explicit sandbox confirmation", () => {
  const store = sandbox();
  const order = store.createOrder({ userId: "player-1", sku: "astral_titan", idempotencyKey: "checkout-4" });
  assert.deepEqual(store.getEntitlements("player-1"), []);
  const paid = store.confirmTestPayment({ orderId: order.orderId, eventId: "sandbox-event-1" });
  assert.equal(paid.status, "paid");
  assert.deepEqual(store.getEntitlements("player-1"), ["astralTitan"]);
});

test("duplicate payment event is idempotent and cannot fulfill another order", () => {
  const store = sandbox();
  const first = store.createOrder({ userId: "player-1", sku: "astral_titan", idempotencyKey: "checkout-5" });
  const second = store.createOrder({ userId: "player-2", sku: "astral_titan", idempotencyKey: "checkout-6" });
  store.confirmTestPayment({ orderId: first.orderId, eventId: "same-event" });
  assert.equal(store.confirmTestPayment({ orderId: first.orderId, eventId: "same-event" }).status, "paid");
  assert.throws(() => store.confirmTestPayment({ orderId: second.orderId, eventId: "same-event" }), /already used/);
  assert.deepEqual(store.getEntitlements("player-2"), []);
});

test("entitlements are isolated by account", () => {
  const store = sandbox();
  const order = store.createOrder({ userId: "player-a", sku: "astral_titan", idempotencyKey: "checkout-7" });
  store.confirmTestPayment({ orderId: order.orderId, eventId: "event-a" });
  assert.deepEqual(store.getEntitlements("player-b"), []);
});
