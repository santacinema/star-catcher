import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const workerPath = process.env.WORKER_CANDIDATE_PATH || new URL("../worker-auth-candidate.js", import.meta.url).pathname;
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
    try { const out = items.map(s => sqlite.prepare(s.sql).run(...s.args)); sqlite.exec("COMMIT"); return out; }
    catch (e) { sqlite.exec("ROLLBACK"); throw e; }
  }
};
const env = { DB, YANDEX_CLIENT_ID: "test-client", YANDEX_CLIENT_SECRET: "test-secret" };
const api = "https://star-catcher-api.santacinema.workers.dev";
const origin = "https://santacinema.github.io";
const req = (path, options = {}) => new Request(api + path, { ...options, headers: { Origin: origin, ...(options.headers || {}) } });
const originalFetch = globalThis.fetch;
const originalNow = Date.now;
let fetchMode = "ok";
globalThis.fetch = async (url, init = {}) => {
  if (String(url).includes("oauth.yandex.ru/token")) {
    if (fetchMode === "token-fail") return new Response("denied", { status: 400 });
    if (fetchMode === "token-throw") throw new Error("network down");
    assert.equal(new URLSearchParams(init.body).get("redirect_uri"), api + "/auth/yandex/callback");
    return Response.json({ access_token: "mock-access-token" });
  }
  if (String(url).includes("login.yandex.ru/info")) {
    if (fetchMode === "profile-fail") return new Response("unavailable", { status: 503 });
    if (fetchMode === "profile-invalid") return Response.json({});
    return Response.json({ id: "edge-case-user", default_email: "test@example.invalid" });
  }
  throw new Error("Unexpected URL " + url);
};
async function begin() {
  const r = await worker.fetch(req("/auth/yandex/start"), env);
  assert.equal(r.status, 302);
  return { state: new URL(r.headers.get("Location")).searchParams.get("state"), cookie: r.headers.get("Set-Cookie").split(";")[0] };
}
async function callback(state, cookie, extra = "") {
  return worker.fetch(new Request(api + "/auth/yandex/callback?state=" + encodeURIComponent(state) + extra, { headers: cookie ? { Cookie: cookie } : {} }), env);
}
async function login() {
  const s = await begin();
  const r = await callback(s.state, s.cookie, "&code=mock-code");
  assert.equal(r.status, 302);
  return new URLSearchParams(new URL(r.headers.get("Location")).hash.slice(1)).get("auth_ticket");
}
try {
  let checks = 0;
  let s = await begin();
  let r = await callback(s.state, s.cookie + "x", "&code=mock-code");
  assert.match(r.headers.get("Location"), /invalid_or_expired_state/); checks++;
  r = await callback(s.state, s.cookie, "&code=mock-code");
  assert.equal(r.status, 302); checks++;
  r = await callback(s.state, s.cookie, "&code=mock-code");
  assert.match(r.headers.get("Location"), /invalid_or_expired_state/); checks++;
  s = await begin();
  const base = originalNow();
  Date.now = () => base + 601000;
  r = await callback(s.state, s.cookie, "&code=mock-code");
  assert.match(r.headers.get("Location"), /invalid_or_expired_state/); checks++;
  Date.now = originalNow;
  s = await begin();
  r = await callback(s.state, s.cookie, "&error=access_denied");
  assert.match(r.headers.get("Location"), /provider_denied/); checks++;
  for (const [mode, expected] of [["token-fail","token_exchange_failed"],["profile-fail","profile_lookup_failed"],["profile-invalid","invalid_profile"]]) {
    fetchMode = mode; s = await begin(); r = await callback(s.state, s.cookie, "&code=mock-code");
    assert.match(r.headers.get("Location"), new RegExp(expected)); checks++;
  }
  fetchMode = "ok";
  let ticket = await login();
  Date.now = () => originalNow() + 91000;
  r = await worker.fetch(req("/api/auth/exchange", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ticket}) }), env);
  assert.equal(r.status, 401); checks++;
  Date.now = originalNow;
  ticket = await login();
  r = await worker.fetch(req("/api/auth/exchange", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ticket}) }), env);
  assert.equal(r.status, 200);
  const session = await r.json(); checks++;
  r = await worker.fetch(req("/api/auth/exchange", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ticket}) }), env);
  assert.equal(r.status, 401); checks++;
  Date.now = () => originalNow() + 31 * 24 * 60 * 60 * 1000;
  r = await worker.fetch(req("/api/me", { headers:{Authorization:"Bearer " + session.token} }), env);
  assert.equal(r.status, 401); checks++;
  Date.now = originalNow;
  const ticket2 = await login();
  r = await worker.fetch(req("/api/auth/exchange", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ticket:ticket2}) }), env);
  assert.equal(r.status, 200);
  const active = await r.json();
  r = await worker.fetch(req("/api/logout", { method:"POST", headers:{Authorization:"Bearer " + active.token} }), env);
  assert.equal(r.status, 200);
  r = await worker.fetch(req("/api/me", { headers:{Authorization:"Bearer " + active.token} }), env);
  assert.equal(r.status, 401); checks++;
  console.log("PASS: " + checks + " additional OAuth edge-case assertions.");
} finally {
  Date.now = originalNow;
  globalThis.fetch = originalFetch;
  sqlite.close();
}
