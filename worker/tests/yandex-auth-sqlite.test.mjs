import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const workerPath = new URL("../worker-auth-no-domain-candidate.js", import.meta.url);
const source = readFileSync(workerPath, "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));

const sqlite = new DatabaseSync(":memory:");
sqlite.exec([
"CREATE TABLE users (id TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
"CREATE TABLE auth_identities (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, provider TEXT NOT NULL, provider_subject TEXT NOT NULL, email TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
"CREATE UNIQUE INDEX auth_identity_provider_subject ON auth_identities(provider, provider_subject)",
"CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, token_hash TEXT NOT NULL UNIQUE, expires_at INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, revoked_at INTEGER)",
"CREATE TABLE login_tickets (ticket_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
"CREATE TABLE oauth_states (state_hash TEXT PRIMARY KEY, provider TEXT NOT NULL, nonce_hash TEXT, expires_at INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
"CREATE TABLE auth_rate_limits (scope TEXT NOT NULL, key_hash TEXT NOT NULL, window_start INTEGER NOT NULL, request_count INTEGER NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(scope, key_hash))",
"CREATE TABLE player_saves (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, save_json TEXT NOT NULL DEFAULT '{}', version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"
].join(";"));

const DB = {
  prepare(sql) {
    const statement = {
      sql, args: [],
      bind(...args) { this.args = args; return this; },
      first() { return sqlite.prepare(this.sql).get(...this.args) ?? null; },
      run() { return sqlite.prepare(this.sql).run(...this.args); }
    };
    return statement;
  },
  batch(statements) {
    sqlite.exec("BEGIN");
    try {
      const results = statements.map(s => sqlite.prepare(s.sql).run(...s.args));
      sqlite.exec("COMMIT");
      return results;
    } catch (e) {
      sqlite.exec("ROLLBACK");
      throw e;
    }
  }
};

const api = "https://sandbox-api.test.invalid";
const origin = "https://santacinema.github.io";
const env = { DB, APP_RETURN_URL: origin + "/star-catcher/", YANDEX_REDIRECT_URI: api + "/auth/yandex/callback", YANDEX_CLIENT_ID: "local-test-client", YANDEX_CLIENT_SECRET: "local-test-secret" };
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes("oauth.yandex.ru/token")) {
    assert.equal(new URLSearchParams(init.body).get("redirect_uri"), api + "/auth/yandex/callback");
    return Response.json({ access_token: "mock-access-token" });
  }
  if (u.includes("login.yandex.ru/info")) return Response.json({ id: "sqlite-user-42", default_email: "sqlite@example.invalid" });
  throw new Error("Unexpected network request: " + u);
};

const request = (path, options = {}) => new Request(api + path, {
  ...options, headers: { Origin: origin, ...(options.headers || {}) }
});

try {
  let res = await worker.fetch(request("/api/health"), env);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).database, "connected");

  res = await worker.fetch(request("/auth/yandex/start"), env);
  assert.equal(res.status, 302);
  const authUrl = new URL(res.headers.get("Location"));
  const state = authUrl.searchParams.get("state");
  const stateCookie = res.headers.get("Set-Cookie").split(";")[0];
  assert.ok(state);

  res = await worker.fetch(new Request(api + "/auth/yandex/callback?code=mock-code&state=" + state, {
    headers: { Cookie: stateCookie }
  }), env);
  assert.equal(res.status, 302);
  const ticket = new URLSearchParams(new URL(res.headers.get("Location")).hash.slice(1)).get("auth_ticket");
  assert.ok(ticket);

  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM users").get().n, 1);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM auth_identities").get().n, 1);

  res = await worker.fetch(request("/api/auth/exchange", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ticket })
  }), env);
  assert.equal(res.status, 200);
  const session = await res.json();

  res = await worker.fetch(request("/api/me", { headers: { Authorization: "Bearer " + session.accessToken } }), env);
  assert.equal(res.status, 200);

  res = await worker.fetch(request("/api/logout", {
    method: "POST", headers: { Authorization: "Bearer " + session.token }
  }), env);
  assert.equal(res.status, 200);

  res = await worker.fetch(request("/api/me", { headers: { Authorization: "Bearer " + session.token } }), env);
  assert.equal(res.status, 401);

  const save = sqlite.prepare("SELECT save_json, version FROM player_saves WHERE user_id = (SELECT id FROM users LIMIT 1)").get();
  assert.equal(save, undefined); // schema is ready; cloud-save API is not implemented yet

  console.log("PASS: actual SQLite SQL compatibility for current D1 schema; health, OAuth state insert/consume, user+identity batch insert, login ticket insert/consume, session insert/read/revoke.");
} finally {
  globalThis.fetch = originalFetch;
  sqlite.close();
}

