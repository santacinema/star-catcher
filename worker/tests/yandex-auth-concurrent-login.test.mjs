import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const workerPath = new URL("../worker-auth-candidate.js", import.meta.url);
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
    catch (error) { sqlite.exec("ROLLBACK"); throw error; }
  }
};
const env = { DB, YANDEX_CLIENT_ID: "test-client", YANDEX_CLIENT_SECRET: "test-secret" };
const api = "https://star-catcher-api.santacinema.workers.dev";
const origin = "https://santacinema.github.io";
const req = (path, options = {}) => new Request(api + path, { ...options, headers: { Origin: origin, ...(options.headers || {}) } });
const originalFetch = globalThis.fetch;
globalThis.fetch = async url => {
  if (String(url).includes("oauth.yandex.ru/token")) return Response.json({ access_token: "mock-token" });
  if (String(url).includes("login.yandex.ru/info")) return Response.json({ id: "same-yandex-subject", default_email: "same@example.invalid" });
  throw new Error("Unexpected URL: " + url);
};
async function begin() {
  const response = await worker.fetch(req("/auth/yandex/start"), env);
  assert.equal(response.status, 302);
  return { state: new URL(response.headers.get("Location")).searchParams.get("state"),
    cookie: response.headers.get("Set-Cookie").split(";")[0] };
}
async function callback(flow) {
  return worker.fetch(new Request(api + "/auth/yandex/callback?state=" + flow.state + "&code=mock-code", {
    headers: { Cookie: flow.cookie }
  }), env);
}
try {
  const flows = await Promise.all([begin(), begin()]);
  const callbacks = await Promise.all(flows.map(callback));
  for (const response of callbacks) assert.equal(response.status, 302);

  const counts = {
    users: sqlite.prepare("SELECT COUNT(*) AS n FROM users").get().n,
    identities: sqlite.prepare("SELECT COUNT(*) AS n FROM auth_identities").get().n,
    tickets: sqlite.prepare("SELECT COUNT(*) AS n FROM login_tickets").get().n
  };
  assert.deepEqual(counts, { users: 1, identities: 1, tickets: 2 });

  const tickets = callbacks.map(response =>
    new URLSearchParams(new URL(response.headers.get("Location")).hash.slice(1)).get("auth_ticket"));
  assert.ok(tickets.every(Boolean));
  const exchanges = await Promise.all(tickets.map(ticket =>
    worker.fetch(req("/api/auth/exchange", { method: "POST",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ticket }) }), env)));
  const sessions = await Promise.all(exchanges.map(async response => {
    assert.equal(response.status, 200);
    return response.json();
  }));
  const meResponses = await Promise.all(sessions.map(session =>
    worker.fetch(req("/api/me", { headers: { Authorization: "Bearer " + session.token } }), env)));
  const profiles = await Promise.all(meResponses.map(async response => {
    assert.equal(response.status, 200);
    return response.json();
  }));
  assert.equal(profiles[0].user.id, profiles[1].user.id);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM users").get().n, 1);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM auth_identities").get().n, 1);
  console.log("PASS: concurrent first-login race; two OAuth callbacks for the same provider subject created exactly one user and one identity; both tickets exchanged into valid sessions for the same account.");
} finally {
  globalThis.fetch = originalFetch;
  sqlite.close();
}
