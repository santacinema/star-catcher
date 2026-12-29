import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { fulfillSandboxPayment } from "../payments/payment-repository.mjs";

const migration = readFileSync(new URL("../migrations/0004_payment_sandbox.sql", import.meta.url), "utf8");

function makeDb() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON; CREATE TABLE users (id TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);");
  sqlite.exec(migration);
  sqlite.prepare("INSERT INTO users(id) VALUES (?)").run("player-1");
  sqlite.prepare("INSERT INTO payment_products(sku, entitlement_id, amount_minor, currency, active) VALUES ('astral_titan','astralTitan',49900,'RUB',1)").run();
  sqlite.prepare(`INSERT INTO payment_orders(order_id,user_id,sku,entitlement_id,amount_minor,currency,idempotency_key,provider)
    VALUES ('order-1','player-1','astral_titan','astralTitan',49900,'RUB','idem-1','sandbox')`).run();

  const db = {
    prepare(sql) {
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        async first() { return sqlite.prepare(sql).get(...args) ?? null; },
        async run() { return sqlite.prepare(sql).run(...args); },
        _sql: sql, _args: () => args
      };
    },
    async batch(statements) {
      sqlite.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map(s => sqlite.prepare(s._sql).run(...s._args()));
        sqlite.exec("COMMIT");
        return results.map(r => ({ meta: { changes: Number(r.changes) } }));
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
    sqlite
  };
  return db;
}

const event = (overrides = {}) => ({
  orderId: "order-1",
  eventId: "evt-1",
  payloadHash: "a".repeat(64),
  ...overrides
});

test("fulfillment atomically marks order paid and grants entitlement", async () => {
  const db = makeDb();
  assert.deepEqual(await fulfillSandboxPayment(db, event()), { status: "fulfilled", orderId: "order-1" });
  assert.equal(db.sqlite.prepare("SELECT status FROM payment_orders WHERE order_id='order-1'").get().status, "paid");
  assert.equal(db.sqlite.prepare("SELECT status FROM player_entitlements WHERE user_id='player-1' AND entitlement_id='astralTitan'").get().status, "active");
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM payment_events").get().n, 1);
  db.sqlite.close();
});

test("same event replay is idempotent only when every immutable event field matches", async () => {
  const db = makeDb();
  await fulfillSandboxPayment(db, event());
  assert.deepEqual(await fulfillSandboxPayment(db, event()), { status: "duplicate", orderId: "order-1" });
  await assert.rejects(() => fulfillSandboxPayment(db, event({ payloadHash: "b".repeat(64) })), /different content/);
  await assert.rejects(() => fulfillSandboxPayment(db, event({ orderId: "order-2" })), /different content/);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM payment_events").get().n, 1);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM player_entitlements").get().n, 1);
  db.sqlite.close();
});

test("event id cannot be replayed for another order", async () => {
  const db = makeDb();
  db.sqlite.prepare(`INSERT INTO payment_orders(order_id,user_id,sku,entitlement_id,amount_minor,currency,idempotency_key,provider)
    VALUES ('order-2','player-1','astral_titan','astralTitan',49900,'RUB','idem-2','sandbox')`).run();
  await fulfillSandboxPayment(db, event());
  await assert.rejects(() => fulfillSandboxPayment(db, event({ orderId: "order-2" })), /different content/);
  db.sqlite.close();
});

test("missing, non-sandbox, cancelled, and already-paid orders cannot be fulfilled", async () => {
  const db = makeDb();
  await assert.rejects(() => fulfillSandboxPayment(db, event({ orderId: "missing" })), /rejected/);
  db.sqlite.prepare("UPDATE payment_orders SET status='cancelled' WHERE order_id='order-1'").run();
  await assert.rejects(() => fulfillSandboxPayment(db, event({ eventId: "evt-cancel" })), /rejected/);
  db.sqlite.prepare("UPDATE payment_orders SET status='paid', provider='robokassa' WHERE order_id='order-1'").run();
  await assert.rejects(() => fulfillSandboxPayment(db, event({ eventId: "evt-real" })), /rejected/);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM payment_events").get().n, 0);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM player_entitlements").get().n, 0);
  db.sqlite.close();
});

test("entitlement constraint failure rolls back event and order update", async () => {
  const db = makeDb();
  db.sqlite.prepare("INSERT INTO player_entitlements(user_id,entitlement_id,source_order_id) VALUES ('player-1','astralTitan','order-1')").run();
  await assert.rejects(() => fulfillSandboxPayment(db, event()));
  assert.equal(db.sqlite.prepare("SELECT status FROM payment_orders WHERE order_id='order-1'").get().status, "pending");
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM payment_events").get().n, 0);
  db.sqlite.close();
});

test("rejects malformed or extra event fields", async () => {
  const db = makeDb();
  await assert.rejects(() => fulfillSandboxPayment(db, { ...event(), amountMinor: 1 }), /Unexpected/);
  await assert.rejects(() => fulfillSandboxPayment(db, { ...event(), payloadHash: "not-a-hash" }), /Invalid payload hash/);
  db.sqlite.close();
});
