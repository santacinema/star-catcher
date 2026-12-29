// Isolated in-memory sandbox only. Never import this module from the live Worker.
export const SANDBOX_CATALOG = Object.freeze({
  astral_titan: Object.freeze({
    sku: "astral_titan",
    entitlementId: "astralTitan",
    amountMinor: 49900,
    currency: "RUB"
  })
});

function copy(value) {
  return structuredClone(value);
}

export class PurchaseSandbox {
  constructor({ enabled = false } = {}) {
    if (enabled !== true) throw new Error("Purchase sandbox must be explicitly enabled");
    this.orders = new Map();
    this.idempotency = new Map();
    this.paymentEvents = new Map();
    this.entitlements = new Map();
  }

  createOrder(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new Error("Invalid order request");
    }
    const keys = Object.keys(input);
    if (keys.some(key => !["userId", "sku", "idempotencyKey"].includes(key))) {
      throw new Error("Unexpected order fields");
    }
    const { userId, sku, idempotencyKey } = input;
    if (typeof userId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(userId)) {
      throw new Error("Invalid user");
    }
    if (typeof sku !== "string" || !Object.hasOwn(SANDBOX_CATALOG, sku)) {
      throw new Error("Unknown product");
    }
    if (typeof idempotencyKey !== "string" || !/^[a-zA-Z0-9._:-]{1,96}$/.test(idempotencyKey)) {
      throw new Error("Invalid idempotency key");
    }

    const idem = userId + ":" + idempotencyKey;
    const existingId = this.idempotency.get(idem);
    if (existingId) return copy(this.orders.get(existingId));

    const product = SANDBOX_CATALOG[sku];
    const order = Object.freeze({
      orderId: crypto.randomUUID(),
      userId,
      sku,
      entitlementId: product.entitlementId,
      amountMinor: product.amountMinor,
      currency: product.currency,
      status: "pending",
      createdAt: new Date().toISOString()
    });
    this.orders.set(order.orderId, order);
    this.idempotency.set(idem, order.orderId);
    return copy(order);
  }

  confirmTestPayment({ orderId, eventId } = {}) {
    if (typeof orderId !== "string" || typeof eventId !== "string" ||
        !/^[a-zA-Z0-9._:-]{1,128}$/.test(eventId)) {
      throw new Error("Invalid sandbox payment event");
    }
    const order = this.orders.get(orderId);
    if (!order) throw new Error("Unknown order");

    const priorOrderId = this.paymentEvents.get(eventId);
    if (priorOrderId && priorOrderId !== orderId) {
      throw new Error("Payment event already used");
    }
    if (order.status === "paid") return copy(order);

    this.paymentEvents.set(eventId, orderId);
    const paid = Object.freeze({ ...order, status: "paid", paidAt: new Date().toISOString() });
    this.orders.set(orderId, paid);
    const owned = this.entitlements.get(order.userId) || new Set();
    owned.add(order.entitlementId);
    this.entitlements.set(order.userId, owned);
    return copy(paid);
  }

  getEntitlements(userId) {
    return [...(this.entitlements.get(userId) || new Set())].sort();
  }

  getOrder(orderId) {
    const order = this.orders.get(orderId);
    return order ? copy(order) : null;
  }
}
