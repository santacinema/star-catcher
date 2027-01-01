import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const workerPath = new URL("../worker-auth-no-domain-candidate.js", import.meta.url);
const source = readFileSync(workerPath, "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
const sqlite = new DatabaseSync(":memory:");
sqlite.exec(`
CREATE TABLE users (id TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE auth_identities (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, provider TEXT NOT NULL, provider_subject TEXT NOT NULL, email TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE UNIQUE INDEX auth_identity_provider_subject ON auth_identities(provider, provider_subject);
CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, token_hash TEXT NOT NULL UNIQUE, expires_at INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, revoked_at INTEGER);
CREATE TABLE login_tickets (ticket_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE oauth_states (state_hash TEXT PRIMARY KEY, provider TEXT NOT NULL, nonce_hash TEXT, expires_at INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE auth_rate_limits (scope TEXT NOT NULL, key_hash TEXT NOT NULL, window_start INTEGER NOT NULL, request_count INTEGER NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(scope, key_hash));
CREATE TABLE player_saves (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, save_json TEXT NOT NULL DEFAULT '{}', version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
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
const api = "https://sandbox-api.test.invalid";
const origin = "https://santacinema.github.io";
const env = { DB, APP_RETURN_URL: origin + "/star-catcher/", YANDEX_REDIRECT_URI: api + "/auth/yandex/callback", YANDEX_CLIENT_ID: "test-client", YANDEX_CLIENT_SECRET: "test-secret" };
const req = (path, options = {}) => new Request(api + path, { ...options, headers: { Origin: origin, ...(options.headers || {}) } });
const originalFetch = globalThis.fetch;
let mode = "ok";
globalThis.fetch = async (url, init = {}) => {
  if (String(url).includes("oauth.yandex.ru/token")) {
    if (mode === "timeout") throw new Error("simulated provider timeout");
    if (mode === "bad-token-json") return new Response("{", { status: 200 });
    return Response.json({ access_token: "mock-access-token" });
  }
  if (String(url).includes("login.yandex.ru/info")) {
    if (mode === "bad-profile-json") return new Response("{", { status: 200 });
    return Response.json({ id: "hardening-extra-user" });
  }
  throw new Error("Unexpected URL " + url);
};
async function begin() {
  const r = await worker.fetch(req("/auth/yandex/start"), env);
  assert.equal(r.status, 302);
  return { state: new URL(r.headers.get("Location")).searchParams.get("state"),
    cookie: r.headers.get("Set-Cookie").split(";")[0] };
}
async function callback(flow, query = "") {
  return worker.fetch(new Request(api + "/auth/yandex/callback?state=" + flow.state + "&code=mock-code" + query,
    { headers: { Cookie: flow.cookie } }), env);
}
try {
  let checks = 0;
  let f = await begin();
  let r = await callback(f, "&state=" + f.state);
  assert.match(r.headers.get("Location"), /malformed_callback/); checks++;
  // Rejected duplicate parameters must not consume the valid flow.
  r = await callback(f);
  assert.equal(r.status, 302);
  assert.match(r.headers.get("Location"), /auth_ticket=/); checks++;

  f = await begin();
  r = await worker.fetch(new Request(api + "/auth/yandex/callback?state=" + "a".repeat(4097) + "&code=x",
    { headers: { Cookie: f.cookie } }), env);
  assert.match(r.headers.get("Location"), /invalid_or_expired_state/); checks++;

  mode = "timeout";
  f = await begin();
  r = await callback(f);
  assert.match(r.headers.get("Location"), /token_exchange_unavailable/); checks++;

  mode = "bad-token-json";
  f = await begin();
  r = await callback(f);
  assert.match(r.headers.get("Location"), /token_exchange_invalid_response/); checks++;

  mode = "bad-profile-json";
  f = await begin();
  r = await callback(f);
  assert.match(r.headers.get("Location"), /profile_lookup_invalid_response/); checks++;

  mode = "ok";
  r = await worker.fetch(req("/api/auth/exchange", { method: "POST",
    headers: { "Content-Type": "application/json", "Content-Length": "2049" },
    body: JSON.stringify({ ticket: "a".repeat(64) }) }), env);
  assert.equal(r.status, 413); checks++;

  console.log("PASS: " + checks + " hardened callback/body assertions (duplicate params, replay-safe rejection, oversized state, provider timeout, malformed token/profile JSON, declared oversized body).");
} finally {
  globalThis.fetch = originalFetch;
  sqlite.close();
}
