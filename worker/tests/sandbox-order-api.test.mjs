import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createSandboxOrderApi } from "../payments/sandbox-order-api.mjs";
import { fulfillSandboxPayment } from "../payments/payment-repository.mjs";

const migration = readFileSync(new URL("../migrations/0004_payment_sandbox.sql", import.meta.url), "utf8");

function makeDb() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON; CREATE TABLE users (id TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);");
  sqlite.exec(migration);
  sqlite.prepare("INSERT INTO users(id) VALUES (?)").run("player-1");
  sqlite.prepare("INSERT INTO payment_products(sku, entitlement_id, amount_minor, currency, active) VALUES ('astral_titan','astralTitan',49900,'RUB',1)").run();
  sqlite.prepare("INSERT INTO users(id) VALUES (?)").run("player-2");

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

const setup = t => {
  const db = makeDb();
  t.after(() => db.sqlite.close());
  // Fixture-only auth. Never use client-controlled identity in a deployed Worker.
  const api = () => createSandboxOrderApi({ enabled: true, db, authenticate: request =>
    ({ "Bearer fixture-one": "player-1", "Bearer fixture-two": "player-2" })[request.headers.get("authorization")] ?? null });
  const call = (path, body, auth = "fixture-one", handler = api()) => handler(new Request("https://test.invalid" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { authorization: "Bearer " + auth, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  }));
  return { db, api, call };
};
const order = (key = "retry-1", sku = "astral_titan") => ({ sku, idempotencyKey: key });
test("disabled by default and requires trusted auth", () => {
  assert.throws(() => createSandboxOrderApi(), /explicitly enabled/);
  assert.throws(() => createSandboxOrderApi({ enabled: true }), /authentication/);
});
test("create, persist, retry original price, and owner-only status", async t => {
  const { db, call, api } = setup(t);
  const created = await call("/sandbox/orders", order());
  assert.equal(created.status, 201);
  assert.equal(created.headers.get("cache-control"), "no-store");
  const original = await created.json();
  assert.equal(original.amountMinor, 49900);
  assert.equal(original.status, "pending");
  assert.equal(original.currency, "RUB");
  assert.equal(Object.hasOwn(original, "userId"), false);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM player_entitlements").get().n, 0);
  db.sqlite.exec("UPDATE payment_products SET amount_minor=59900, active=0");
  const retry = await call("/sandbox/orders", order(), "fixture-one", api());
  assert.equal(retry.status, 200);
  assert.deepEqual(await retry.json(), original);
  const path = "/sandbox/orders/" + original.orderId;
  assert.deepEqual(await (await call(path)).json(), original);
  assert.equal((await call(path, undefined, "fixture-two")).status, 404);
  assert.equal((await call("/sandbox/orders/missing")).status, 404);
  assert.equal((await call(path, undefined, "bad")).status, 401);
  assert.equal((await call("/sandbox/orders", order("retry-1", "other"))).status, 409);
});
test("parallel independent keys cannot create multiple orders; accounts isolated", async t => {
  const { db, call } = setup(t);
  const responses = await Promise.all([call("/sandbox/orders", order("one")), call("/sandbox/orders", order("two"))]);
  assert.deepEqual(responses.map(r => r.status).sort(), [201,409]);
  assert.equal((await call("/sandbox/orders", order("one"), "fixture-two")).status, 201);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM payment_orders").get().n, 2);
});
test("confirmation is internal only; fulfilled account cannot buy again", async t => {
  const { db, call } = setup(t);
  const original = await (await call("/sandbox/orders", order())).json();
  assert.equal((await call("/sandbox/orders/" + original.orderId + "/confirm", {})).status, 404);
  await fulfillSandboxPayment(db, { orderId: original.orderId, eventId: "evt-1", payloadHash: "a".repeat(64) });
  assert.equal((await (await call("/sandbox/orders/" + original.orderId)).json()).status, "paid");
  assert.equal((await call("/sandbox/orders", order("repeat"))).status, 409);
});
test("reject injected fields, unknown/inactive products, unauthenticated create, oversized body", async t => {
  const { db, call } = setup(t);
  for (const field of ["userId","amountMinor","status","provider","entitlementId"]) {
    assert.equal((await call("/sandbox/orders", { ...order(), [field]: "fake" })).status, 400);
  }
  assert.equal((await call("/sandbox/orders", order(), "bad")).status, 401);
  assert.equal((await call("/sandbox/orders", order("key","unknown"))).status, 404);
  assert.equal((await call("/sandbox/orders", order("x".repeat(3000)))).status, 413);
  db.sqlite.exec("UPDATE payment_products SET active=0");
  assert.equal((await call("/sandbox/orders", order())).status, 404);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM payment_orders").get().n, 0);
});
test("real provider orders are never returned or reused", async t => {
  const { db, call } = setup(t);
  db.sqlite.exec("INSERT INTO payment_orders(order_id,user_id,sku,entitlement_id,amount_minor,currency,idempotency_key,provider) VALUES ('real','player-1','astral_titan','astralTitan',49900,'RUB','retry-1','robokassa')");
  assert.equal((await call("/sandbox/orders/real")).status, 404);
  assert.equal((await call("/sandbox/orders", order())).status, 409);
});
