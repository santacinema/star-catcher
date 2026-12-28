import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const source = readFileSync(new URL("../worker-auth-hardened-candidate.js", import.meta.url), "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
const sqlite = new DatabaseSync(":memory:");
sqlite.exec(`
CREATE TABLE users (id TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE auth_identities (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, provider TEXT NOT NULL, provider_subject TEXT NOT NULL, email TEXT);
CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at INTEGER NOT NULL, revoked_at INTEGER);
CREATE TABLE login_tickets (ticket_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE oauth_states (state_hash TEXT PRIMARY KEY, provider TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE player_saves (user_id TEXT PRIMARY KEY, save_json TEXT NOT NULL DEFAULT '{}', version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE auth_rate_limits (scope TEXT NOT NULL, key_hash TEXT NOT NULL, window_start INTEGER NOT NULL, request_count INTEGER NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(scope,key_hash));
`);
const DB = {
  prepare(sql) {
    const s = { sql, args: [], bind(...args) { this.args = args; return this; },
      first() { return sqlite.prepare(this.sql).get(...this.args) ?? null; },
      run() { return sqlite.prepare(this.sql).run(...this.args); } };
    return s;
  },
  batch(items) {
    sqlite.exec("BEGIN");
    try { const result = items.map(s => sqlite.prepare(s.sql).run(...s.args)); sqlite.exec("COMMIT"); return result; }
    catch (e) { sqlite.exec("ROLLBACK"); throw e; }
  }
};
const env = { DB, YANDEX_CLIENT_ID: "test-client", YANDEX_CLIENT_SECRET: "test-secret" };
const api = "https://star-catcher-api.santacinema.workers.dev";
const origin = "https://santacinema.github.io";
const ip = "198.51.100.42";
const request = (path, options = {}) => new Request(api + path, {
  ...options, headers: { Origin: origin, "CF-Connecting-IP": ip, ...(options.headers || {}) }
});
let checks = 0;

// Yandex start: fixed-window limit is enforced and returns Retry-After.
for (let i = 0; i < 10; i++) {
  const response = await worker.fetch(request("/auth/yandex/start"), env);
  assert.equal(response.status, 302);
}
let response = await worker.fetch(request("/auth/yandex/start"), env);
assert.equal(response.status, 429);
assert.ok(Number(response.headers.get("Retry-After")) > 0);
checks++;

// Callback attempts are independently limited before state processing.
for (let i = 0; i < 20; i++) {
  response = await worker.fetch(request("/auth/yandex/callback?state=bad&code=x"), env);
  assert.equal(response.status, 302);
}
response = await worker.fetch(request("/auth/yandex/callback?state=bad&code=x"), env);
assert.equal(response.status, 429); checks++;

// Ticket exchange has its own independent limit.
for (let i = 0; i < 30; i++) {
  response = await worker.fetch(request("/api/auth/exchange", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}"
  }), env);
  assert.equal(response.status, 400);
}
response = await worker.fetch(request("/api/auth/exchange", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: "{}"
}), env);
assert.equal(response.status, 429); checks++;

// Scheduled cleanup removes expired states/tickets/sessions and old revoked sessions,
// while preserving valid records and recently revoked sessions.
const now = Math.floor(Date.now() / 1000);
sqlite.exec("DELETE FROM oauth_states; DELETE FROM login_tickets; DELETE FROM sessions;");
sqlite.prepare("INSERT INTO oauth_states (state_hash,provider,expires_at) VALUES ('old-state','yandex',?),('live-state','yandex',?)").run(now-1,now+600);
sqlite.prepare("INSERT INTO login_tickets (ticket_hash,user_id,expires_at) VALUES ('old-ticket','u',?),('live-ticket','u',?)").run(now-1,now+60);
sqlite.prepare("INSERT INTO sessions (id,user_id,token_hash,expires_at,revoked_at) VALUES ('expired','u','h1',?,NULL),('live','u','h2',?,NULL),('old-revoked','u','h3',?,?),('recent-revoked','u','h4',?,?)")
  .run(now-1,now+3600,now+3600,now-8*86400,now+3600,now-3600);
sqlite.prepare("INSERT INTO auth_rate_limits (scope,key_hash,window_start,request_count) VALUES ('old','k1',?,1),('recent','k2',?,1)")
  .run(now-2*86400,now-60);
let scheduledPromise;
worker.scheduled({ cron: "0 4 * * *" }, env, { waitUntil(p) { scheduledPromise = p; } });
await scheduledPromise;
const count = sql => sqlite.prepare(sql).get().n;
assert.equal(count("SELECT COUNT(*) AS n FROM oauth_states"), 1);
assert.equal(count("SELECT COUNT(*) AS n FROM login_tickets"), 1);
assert.equal(count("SELECT COUNT(*) AS n FROM sessions"), 2);
assert.equal(count("SELECT COUNT(*) AS n FROM auth_rate_limits WHERE key_hash = 'k1'"), 0);
assert.equal(count("SELECT COUNT(*) AS n FROM auth_rate_limits WHERE key_hash = 'k2'"), 1);
checks++;

sqlite.close();
console.log("PASS: " + checks + " rate-limit and scheduled-cleanup assertions.");
