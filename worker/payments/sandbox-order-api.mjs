// Isolated test API. Never import into the published Worker.
const KEY = /^[a-zA-Z0-9._:-]{1,96}$/;
const ID = /^[a-zA-Z0-9._:-]{1,128}$/;
const FIELDS = "order_id, sku, amount_minor, currency, status, created_at";
const json = (status, body) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const error = (status, code) => json(status, { error: code });
function publicOrder(row) {
  return { orderId: row.order_id, sku: row.sku, amountMinor: row.amount_minor,
    currency: row.currency, status: row.status, createdAt: row.created_at };
}

/**
 * Only for isolated test databases. authenticate(request) must be a trusted
 * server-side session verifier returning a user ID, or null. No confirmation route.
 */
export function createSandboxOrderApi({ enabled = false, db, authenticate } = {}) {
  if (enabled !== true) throw new Error("Sandbox API must be explicitly enabled");
  if (!db || typeof db.prepare !== "function" || typeof authenticate !== "function") {
    throw new Error("Database and trusted authentication required");
  }
  return async function handle(request) {
    const path = new URL(request.url).pathname;
    const collection = path === "/sandbox/orders";
    const match = /^\/sandbox\/orders\/([a-zA-Z0-9._:-]{1,128})$/.exec(path);
    if (!collection && !match) return error(404, "not_found");
    if (request.method !== (collection ? "POST" : "GET")) return error(405, "method_not_allowed");
    try {
      const userId = await authenticate(request);
      if (typeof userId !== "string" || !ID.test(userId)) return error(401, "unauthorized");
      if (match) {
        const row = await db.prepare(`SELECT ${FIELDS} FROM payment_orders
          WHERE order_id=? AND user_id=? AND provider='sandbox'`).bind(match[1], userId).first();
        return row ? json(200, publicOrder(row)) : error(404, "not_found");
      }
      if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
        return error(415, "unsupported_media_type");
      }
      // Bound the actual streamed bytes, not just Content-Length.
      let input;
      try {
        const reader = request.body?.getReader();
        if (!reader) return error(400, "invalid_order");
        let size = 0;
        const decoder = new TextDecoder("utf-8", { fatal: true });
        let body = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 2048) { await reader.cancel(); return error(413, "body_too_large"); }
          body += decoder.decode(value, { stream: true });
        }
        input = JSON.parse(body + decoder.decode());
      } catch { return error(400, "invalid_order"); }
      if (!input || typeof input !== "object" || Array.isArray(input) ||
          Object.keys(input).length !== 2 ||
          !Object.hasOwn(input, "sku") || !Object.hasOwn(input, "idempotencyKey") ||
          typeof input.sku !== "string" || !KEY.test(input.sku) ||
          typeof input.idempotencyKey !== "string" || !KEY.test(input.idempotencyKey)) {
        return error(400, "invalid_order");
      }
      const { sku, idempotencyKey } = input;
      const lookup = () => db.prepare(`SELECT ${FIELDS}, provider FROM payment_orders
        WHERE user_id=? AND idempotency_key=?`).bind(userId, idempotencyKey).first();
      const replay = row => row.provider === "sandbox" && row.sku === sku
        ? json(200, publicOrder(row)) : error(409, "idempotency_conflict");
      const prior = await lookup();
      if (prior) return replay(prior);
      // Atomic conditional write: catalogue snapshot and no duplicate pending/owned entitlement.
      const orderId = crypto.randomUUID();
      await db.prepare(`INSERT INTO payment_orders
        (order_id,user_id,sku,entitlement_id,amount_minor,currency,idempotency_key,provider)
        SELECT ?, ?, p.sku, p.entitlement_id, p.amount_minor, p.currency, ?, 'sandbox'
        FROM payment_products p
        WHERE p.sku=? AND p.active=1 AND p.currency='RUB'
          AND NOT EXISTS (SELECT 1 FROM payment_orders o WHERE o.user_id=? AND
             o.entitlement_id=p.entitlement_id AND o.status IN ('pending','paid'))
          AND NOT EXISTS (SELECT 1 FROM player_entitlements e WHERE e.user_id=? AND
             e.entitlement_id=p.entitlement_id AND e.status='active')
        ON CONFLICT(user_id,idempotency_key) DO NOTHING`)
        .bind(orderId,userId,idempotencyKey,sku,userId,userId).run();
      const row = await lookup();
      if (row) return row.order_id === orderId ? json(201, publicOrder(row)) : replay(row);
      const product = await db.prepare("SELECT sku FROM payment_products WHERE sku=? AND active=1 AND currency='RUB'").bind(sku).first();
      return product ? error(409, "order_or_entitlement_exists") : error(404, "product_unavailable");
    } catch { return error(500, "sandbox_error"); }
  };
}
