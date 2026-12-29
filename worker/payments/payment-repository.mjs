// Isolated persistence helper for sandbox fulfillment. Not imported by the live Worker.
const ID_RE = /^[a-zA-Z0-9._:-]{1,128}$/;
const HASH_RE = /^[a-f0-9]{64}$/i;

function validateEvent(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid sandbox event");
  if (Object.keys(input).some(k => !["orderId", "eventId", "payloadHash"].includes(k))) throw new Error("Unexpected sandbox event fields");
  const { orderId, eventId, payloadHash } = input;
  if (typeof orderId !== "string" || !ID_RE.test(orderId)) throw new Error("Invalid order id");
  if (typeof eventId !== "string" || !ID_RE.test(eventId)) throw new Error("Invalid event id");
  if (typeof payloadHash !== "string" || !HASH_RE.test(payloadHash)) throw new Error("Invalid payload hash");
  return { orderId, eventId, payloadHash };
}

function changes(result) {
  return Number(result?.meta?.changes ?? result?.changes ?? 0);
}

/**
 * Marks one pending sandbox order paid and grants its server-owned entitlement.
 * Call only from an explicitly enabled test harness. Real providers need their
 * own signature/merchant/amount/currency verification before a separate path.
 */
export async function fulfillSandboxPayment(db, input) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new Error("A D1-compatible database is required");
  }
  const { orderId, eventId, payloadHash } = validateEvent(input);

  const existing = await db.prepare(
    "SELECT provider, order_id, event_type, payload_hash FROM payment_events WHERE event_id = ?"
  ).bind(eventId).first();
  if (existing) {
    if (existing.provider !== "sandbox" || existing.order_id !== orderId ||
        existing.event_type !== "payment_succeeded" || existing.payload_hash !== payloadHash) {
      throw new Error("Payment event already used with different content");
    }
    return { status: "duplicate", orderId };
  }

  const statements = [
    db.prepare(`INSERT INTO payment_events(event_id, provider, order_id, event_type, payload_hash)
      SELECT ?, 'sandbox', order_id, 'payment_succeeded', ?
      FROM payment_orders
      WHERE order_id = ? AND provider = 'sandbox' AND status = 'pending'`)
      .bind(eventId, payloadHash, orderId),
    db.prepare(`UPDATE payment_orders
      SET status = 'paid', paid_at = CURRENT_TIMESTAMP
      WHERE order_id = ? AND provider = 'sandbox' AND status = 'pending'
        AND EXISTS (SELECT 1 FROM payment_events WHERE event_id = ? AND order_id = ?)`)
      .bind(orderId, eventId, orderId),
    db.prepare(`INSERT INTO player_entitlements(user_id, entitlement_id, source_order_id)
      SELECT user_id, entitlement_id, order_id
      FROM payment_orders
      WHERE order_id = ? AND status = 'paid'
        AND EXISTS (SELECT 1 FROM payment_events WHERE event_id = ? AND order_id = ?)`)
      .bind(orderId, eventId, orderId)
  ];

  const results = await db.batch(statements);
  if (changes(results?.[0]) !== 1 || changes(results?.[1]) !== 1 || changes(results?.[2]) !== 1) {
    throw new Error("Sandbox fulfillment rejected: order is missing, not pending, or already processed");
  }
  return { status: "fulfilled", orderId };
}
