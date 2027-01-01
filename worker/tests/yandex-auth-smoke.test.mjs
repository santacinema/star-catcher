import fs from "node:fs";
import assert from "node:assert/strict";
const mod = await import(new URL("../worker-auth-hardened-candidate.js", import.meta.url).href);
const worker = mod.default;

function makeDb() {
  const users = new Map(), identities = new Map(), states = new Map(), tickets = new Map(), sessions = new Map(), rateLimits = new Map();
  function stmt(sql, args = []) {
    return {
      bind(...values) { return stmt(sql, values); },
      async first() {
        if (sql.includes("INSERT INTO auth_rate_limits")) {
          const [scope, keyHash, windowStart] = args;
          const key = scope + ":" + keyHash;
          const previous = rateLimits.get(key);
          const request_count = previous && previous.window_start === windowStart ? previous.request_count + 1 : 1;
          rateLimits.set(key, { window_start: windowStart, request_count });
          return { request_count };
        }
        if (sql.includes("SELECT 1 AS database_connected")) return { database_connected: 1 };
        if (sql.startsWith("SELECT user_id FROM auth_identities")) return identities.get(args[0] + ":" + args[1]) || null;
        if (sql.startsWith("DELETE FROM oauth_states")) {
          const [hash, now] = args, row = states.get(hash);
          if (!row || row.provider !== "yandex" || row.expires_at <= now) return null;
          states.delete(hash); return { state_hash: hash };
        }
        if (sql.startsWith("DELETE FROM login_tickets")) {
          const [hash, now] = args, row = tickets.get(hash);
          if (!row || row.expires_at <= now) return null;
          tickets.delete(hash); return { user_id: row.user_id };
        }
        if (sql.startsWith("SELECT users.id")) {
          const [hash, now] = args, s = sessions.get(hash);
          if (!s || s.expires_at <= now || s.revoked_at !== null) return null;
          const u = users.get(s.user_id); return u ? { id: u.id, created_at: u.created_at } : null;
        }
        return null;
      },
      async run() {
        if (sql.startsWith("INSERT INTO oauth_states")) { states.set(args[0], { provider: "yandex", expires_at: args[1] }); return {}; }
        if (sql.startsWith("INSERT INTO login_tickets")) { tickets.set(args[0], { user_id: args[1], expires_at: args[2] }); return {}; }
        if (sql.startsWith("INSERT INTO sessions")) { sessions.set(args[2], { user_id: args[1], expires_at: args[3], revoked_at: null }); return {}; }
        if (sql.startsWith("UPDATE sessions SET revoked_at")) {
          const s = sessions.get(args[1]); if (s && s.revoked_at === null) s.revoked_at = args[0]; return {};
        }
        return {};
      }
    };
  }
  return {
    users, identities, states, tickets, sessions, rateLimits,
    prepare(sql) { return stmt(sql); },
    async batch(items) {
      for (const item of items) {
        const [id, userId, provider, subject, email] = item._args;
        if (item._sql.startsWith("INSERT INTO users")) users.set(id, { id, created_at: new Date().toISOString() });
        else if (item._sql.startsWith("INSERT INTO auth_identities")) identities.set(provider + ":" + subject, { user_id: userId, email });
      }
    }
  };
}
// Add introspection only to this test double's prepared statements for D1 batch.
const originalMakeDb = makeDb;
const db = makeDb();
const realPrepare = db.prepare;
db.prepare = (sql) => {
  const s = realPrepare(sql);
  const oldBind = s.bind;
  s.bind = (...args) => { const bound = oldBind(...args); bound._sql = sql; bound._args = args; return bound; };
  return s;
};

const env = { DB: db, YANDEX_CLIENT_ID: "test-client", YANDEX_CLIENT_SECRET: "test-secret" };
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes("oauth.yandex.ru/token")) {
    assert.equal(new URLSearchParams(init.body).get("redirect_uri"), "https://star-catcher-api.santacinema.workers.dev/auth/yandex/callback");
    return Response.json({ access_token: "mock-access-token" });
  }
  if (u.includes("login.yandex.ru/info")) return Response.json({ id: "yandex-user-42", default_email: "test@example.invalid" });
  throw new Error("Unexpected fetch: " + u);
};
const api = "https://star-catcher-api.santacinema.workers.dev";
const origin = "https://santacinema.github.io";
const req = (path, options = {}) => new Request(api + path, { ...options, headers: { Origin: origin, ...(options.headers || {}) } });

try {
  // Health + OAuth start
  let response = await worker.fetch(req("/api/health"), env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).providers.yandex, true);

  response = await worker.fetch(req("/auth/yandex/start"), env);
  assert.equal(response.status, 302);
  const authorizeUrl = new URL(response.headers.get("Location"));
  assert.equal(authorizeUrl.hostname, "oauth.yandex.ru");
  const state = authorizeUrl.searchParams.get("state");
  const stateCookie = response.headers.get("Set-Cookie").split(";")[0];

  // State mismatch rejected and does not consume the valid state.
  response = await worker.fetch(new Request(api + "/auth/yandex/callback?code=mock-code&state=wrong", { headers: { Cookie: stateCookie } }), env);
  assert.match(response.headers.get("Location"), /invalid_or_expired_state/);

  // Successful callback -> one-time ticket.
  response = await worker.fetch(new Request(api + "/auth/yandex/callback?code=mock-code&state=" + state, { headers: { Cookie: stateCookie } }), env);
  assert.equal(response.status, 302);
  const fragment = new URL(response.headers.get("Location")).hash;
  const ticket = new URLSearchParams(fragment.slice(1)).get("auth_ticket");
  assert.ok(ticket && ticket.length === 64);
  assert.equal(db.identities.size, 1);
  assert.equal(db.users.size, 1);

  // Exchange ticket -> session; ticket replay must fail.
  response = await worker.fetch(req("/api/auth/exchange", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ticket }) }), env);
  assert.equal(response.status, 200);
  const session = await response.json();
  assert.equal(session.ok, true);
  assert.equal(session.token.length, 64);

  response = await worker.fetch(req("/api/auth/exchange", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ticket }) }), env);
  assert.equal(response.status, 401);

  // Session valid, then logout revokes it.
  response = await worker.fetch(req("/api/me", { headers: { Authorization: "Bearer " + session.token } }), env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).user.id, [...db.users.keys()][0]);

  response = await worker.fetch(req("/api/logout", { method: "POST", headers: { Authorization: "Bearer " + session.token } }), env);
  assert.equal(response.status, 200);
  response = await worker.fetch(req("/api/me", { headers: { Authorization: "Bearer " + session.token } }), env);
  assert.equal(response.status, 401);

  // Consumed state cannot be replayed.
  response = await worker.fetch(new Request(api + "/auth/yandex/callback?code=mock-code&state=" + state, { headers: { Cookie: stateCookie } }), env);
  assert.match(response.headers.get("Location"), /invalid_or_expired_state/);

  // Origin protection.
  response = await worker.fetch(new Request(api + "/api/auth/exchange", { method: "POST", headers: { Origin: "https://evil.example", "Content-Type": "application/json" }, body: "{}" }), env);
  assert.equal(response.status, 403);

  console.log("PASS: health, OAuth start, state mismatch, successful callback, identity creation, ticket exchange, ticket replay rejection, session validation, logout revocation, state replay rejection, CORS origin rejection");
} finally {
  globalThis.fetch = originalFetch;
}




