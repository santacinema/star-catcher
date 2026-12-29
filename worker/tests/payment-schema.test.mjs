import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
const migration = readFileSync(new URL("../migrations/0004_payment_sandbox.sql", import.meta.url), "utf8");
function db() {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON; CREATE TABLE users (id TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);");
  database.exec(migration);
  database.prepare("INSERT INTO users(id) VALUES (?)").run("player-1");
  database.prepare("INSERT INTO payment_products(sku, entitlement_id, amount_minor, currency, active) VALUES ('astral_titan', 'astralTitan', 49900, 'RUB', 0)").run();
  return database;
}
test("candidate migration creates tables and is re-runnable", () => {
  const database = db(); assert.doesNotThrow(() => database.exec(migration));
  const names = database.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => row.name);
  for (const name of ["payment_products","payment_orders","payment_events","player_entitlements"]) assert.ok(names.includes(name));
  database.close();
});
test("catalog enforces positive RUB price and defaults inactive", () => {
  const database = db();
  assert.equal(database.prepare("SELECT active FROM payment_products WHERE sku='astral_titan'").get().active, 0);
  assert.throws(() => database.prepare("INSERT INTO payment_products(sku,entitlement_id,amount_minor,currency) VALUES ('bad','bad',100,'USD')").run());
  assert.throws(() => database.prepare("INSERT INTO payment_products(sku,entitlement_id,amount_minor,currency) VALUES ('free','free',0,'RUB')").run());
  database.close();
});
test("orders snapshot server catalog values and enforce account idempotency", () => {
  const database = db();
  const insert = database.prepare("INSERT INTO payment_orders(order_id,user_id,sku,entitlement_id,amount_minor,currency,idempotency_key) SELECT ?, ?, sku, entitlement_id, amount_minor, currency, ? FROM payment_products WHERE sku=?");
  insert.run("order-1","player-1","key-1","astral_titan");
  assert.deepEqual({ ...database.prepare("SELECT amount_minor,currency,status FROM payment_orders WHERE order_id='order-1'").get() }, {amount_minor:49900,currency:"RUB",status:"pending"});
  assert.throws(() => insert.run("order-2","player-1","key-1","astral_titan")); database.close();
});
test("foreign keys prevent orders for unknown users or products", () => {
  const database = db();
  assert.throws(() => database.prepare("INSERT INTO payment_orders(order_id,user_id,sku,entitlement_id,amount_minor,currency,idempotency_key) VALUES ('order-x','missing','astral_titan','astralTitan',49900,'RUB','k')").run());
  assert.throws(() => database.prepare("INSERT INTO payment_orders(order_id,user_id,sku,entitlement_id,amount_minor,currency,idempotency_key) VALUES ('order-y','player-1','unknown','unknown',49900,'RUB','k')").run()); database.close();
});
test("payment event ids and entitlement source orders are unique", () => {
  const database = db();
  database.prepare("INSERT INTO payment_orders(order_id,user_id,sku,entitlement_id,amount_minor,currency,idempotency_key) VALUES ('order-1','player-1','astral_titan','astralTitan',49900,'RUB','key-1')").run();
  const event = database.prepare("INSERT INTO payment_events(event_id,provider,order_id,event_type,payload_hash) VALUES (?,?,?,?,?)");
  event.run("evt-1","sandbox","order-1","payment_succeeded","hash-1");
  assert.throws(() => event.run("evt-1","sandbox","order-1","payment_succeeded","hash-1"));
  database.prepare("INSERT INTO player_entitlements(user_id,entitlement_id,source_order_id) VALUES ('player-1','astralTitan','order-1')").run();
  assert.equal(database.prepare("SELECT status FROM player_entitlements WHERE user_id='player-1'").get().status,"active");
  assert.throws(() => database.prepare("INSERT INTO player_entitlements(user_id,entitlement_id,source_order_id) VALUES ('player-1','another','order-1')").run());
  assert.throws(() => database.prepare("INSERT INTO player_entitlements(user_id,entitlement_id,source_order_id) VALUES ('player-1','astralTitan','order-1')").run());
  database.close();
});
test("entitlement cannot exist without an order", () => {
  const database = db();
  assert.throws(() => database.prepare("INSERT INTO player_entitlements(user_id,entitlement_id,source_order_id) VALUES ('player-1','astralTitan','missing-order')").run());
  database.close();
});