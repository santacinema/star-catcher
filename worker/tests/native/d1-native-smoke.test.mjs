import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Miniflare } from "miniflare";
import { createSandboxOrderApi } from "../../payments/sandbox-order-api.mjs";
import { fulfillSandboxPayment } from "../../payments/payment-repository.mjs";

const migration = readFileSync(
  new URL("../../migrations/0004_payment_sandbox.sql", import.meta.url), "utf8"
);

// Run explicitly with Miniflare installed. This is a local workerd/D1 runtime,
// not a deployed Worker or production/remote D1 database.
test("native local D1: order lifecycle, isolation, races, and atomic rollback", async t => {
  const mf = new Miniflare({
    host: "127.0.0.1",
    port: 0,
    telemetry: { enabled: false },
    enableDevRegistry: false,
    workers: [{
      config: {
        name: "star-catcher-native-d1-smoke",
        compatibilityDate: "2025-12-01",
        manifest: {
          mainModule: "smoke.mjs",
          modules: {
            "smoke.mjs": {
              type: "esm",
              contents: 'export default { fetch() { return new Response("test-only"); } };'
            }
          }
        },
        env: { DB: { type: "d1", id: "star-catcher-native-d1-smoke" } }
      }
    }]
  });
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DB");

  // A deliberately synthetic users table; no production data/configuration.
  await db.prepare("CREATE TABLE users (id TEXT PRIMARY KEY)").run();
  // Migration 0004 consists only of simple DDL without internal semicolons.
  // Prepared statements avoid D1 exec's newline-delimited SQL caveat.
  const statements = migration.replace(/^--.*$/gm, "").split(";")
    .map(sql => sql.trim()).filter(Boolean);
  await db.batch(statements.map(sql => db.prepare(sql)));
  await db.batch([
    db.prepare("INSERT INTO users(id) VALUES (?), (?)").bind("player-1", "player-2"),
    db.prepare("INSERT INTO payment_products(sku, entitlement_id, amount_minor, currency, active) VALUES (?, ?, ?, ?, ?)")
      .bind("astral_titan", "astralTitan", 49900, "RUB", 1)
  ]);

  const api = () => createSandboxOrderApi({
    enabled: true,
    db,
    // Fake authentication belongs to this test only.
    authenticate: request => new Map([
      ["Bearer fixture-one", "player-1"],
      ["Bearer fixture-two", "player-2"]
    ]).get(request.headers.get("authorization")) ?? null
  });
  const call = (path, body, auth = "fixture-one", handler = api()) => handler(new Request("https://test.invalid" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { authorization: "Bearer " + auth, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  }));
  const payload = idempotencyKey => ({ sku: "astral_titan", idempotencyKey });
  const count = async sql => (await db.prepare(sql).first()).n;
  const collection = "/sandbox/orders";

  // Verify concurrent requests operate on a real local D1 binding.
  const keys = ["first", "second"];
  const responses = await Promise.all(keys.map(key => call(collection, payload(key))));
  assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
  const winnerIndex = responses.findIndex(r => r.status === 201);
  const original = await responses[winnerIndex].json();
  assert.equal(original.amountMinor, 49900);
  assert.equal(original.currency, "RUB");
  assert.equal(original.status, "pending");
  assert.equal(await count("SELECT COUNT(*) AS n FROM player_entitlements"), 0);

  const getPath = collection + "/" + original.orderId;
  assert.equal((await call(getPath, undefined, "fixture-two")).status, 404);
  assert.equal((await call(getPath, undefined, "bad")).status, 401);
  assert.equal((await call(getPath + "/confirm", {})).status, 404);
  await db.prepare("UPDATE payment_products SET amount_minor=59900").run();
  const replay = await call(collection, payload(keys[winnerIndex]));
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), original);
  assert.deepEqual(await (await call(getPath)).json(), original);

  // The actual D1 batch must atomically record event, paid order and ownership.
  const event = { orderId: original.orderId, eventId: "evt-1", payloadHash: "a".repeat(64) };
  assert.deepEqual(await fulfillSandboxPayment(db, event), { orderId: original.orderId, status: "fulfilled" });
  assert.deepEqual(await fulfillSandboxPayment(db, event), { orderId: original.orderId, status: "duplicate" });
  await assert.rejects(() => fulfillSandboxPayment(db, { ...event, payloadHash: "c".repeat(64) }), /different content/);
  assert.equal((await (await call(getPath)).json()).status, "paid");
  assert.equal((await call(collection, payload("new"))).status, 409);
  assert.equal(await count("SELECT COUNT(*) AS n FROM payment_events"), 1);
  const entitlement = await db.prepare("SELECT user_id, entitlement_id, source_order_id FROM player_entitlements").first();
  assert.deepEqual({ ...entitlement }, { user_id: "player-1", entitlement_id: "astralTitan", source_order_id: original.orderId });

  // Independent player can buy. Inject a fixture constraint conflict to prove
  // rollback really occurs in the D1 engine, not merely a mock adapter.
  const second = await call(collection, payload(keys[winnerIndex]), "fixture-two");
  assert.equal(second.status, 201);
  const secondOrder = await second.json();
  assert.equal(secondOrder.amountMinor, 59900);
  await assert.rejects(() => fulfillSandboxPayment(db, { ...event, orderId: secondOrder.orderId }), /different content/);
  await db.prepare(
    "INSERT INTO player_entitlements(user_id, entitlement_id, source_order_id) VALUES (?, ?, ?)"
  ).bind("player-2", "astralTitan", secondOrder.orderId).run();
  await assert.rejects(() => fulfillSandboxPayment(db, {
    orderId: secondOrder.orderId, eventId: "evt-rollback", payloadHash: "b".repeat(64)
  }));
  assert.equal((await db.prepare("SELECT status FROM payment_orders WHERE order_id=?").bind(secondOrder.orderId).first()).status, "pending");
  assert.equal(await count("SELECT COUNT(*) AS n FROM payment_events WHERE event_id='evt-rollback'"), 0);
  assert.equal(await count("SELECT COUNT(*) AS n FROM payment_events"), 1);
});
