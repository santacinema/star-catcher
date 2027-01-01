import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";

const workerPath = new URL("../worker-auth-no-domain-candidate.js", import.meta.url);
const migrationPath = new URL("../migrations/0003_player_saves.sql", import.meta.url);
const source = readFileSync(workerPath, "utf8");
const migration = readFileSync(migrationPath, "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
const sqlite = new DatabaseSync(":memory:");
sqlite.exec(`
  CREATE TABLE users (id TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), token_hash TEXT NOT NULL UNIQUE, expires_at INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, revoked_at INTEGER);
  CREATE TABLE auth_rate_limits (scope TEXT NOT NULL, key_hash TEXT NOT NULL, window_start INTEGER NOT NULL, request_count INTEGER NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(scope, key_hash));
`);
sqlite.exec(migration);
sqlite.exec(migration); // migration must be safe to re-apply in a test fixture
const DB = {
  prepare(sql) {
    const statement = { sql, args: [], bind(...args) { this.args = args; return this; },
      first() { return sqlite.prepare(this.sql).get(...this.args) ?? null; },
      run() { return sqlite.prepare(this.sql).run(...this.args); } };
    return statement;
  },
  batch(statements) {
    sqlite.exec("BEGIN");
    try { const result = statements.map(s => sqlite.prepare(s.sql).run(...s.args)); sqlite.exec("COMMIT"); return result; }
    catch (error) { sqlite.exec("ROLLBACK"); throw error; }
  }
};
const now = Math.floor(Date.now() / 1000);
const tokenA = "a".repeat(64), tokenB = "b".repeat(64), expiredToken = "c".repeat(64), revokedToken = "d".repeat(64);
const hash = value => createHash("sha256").update(value).digest("hex");
sqlite.prepare("INSERT INTO users(id) VALUES (?), (?), (?)").run("user-a", "user-b", "user-c");
for (const [id, userId, token, expiresAt, revokedAt] of [
  ["s-a", "user-a", tokenA, now + 900, null],
  ["s-b", "user-b", tokenB, now + 900, null],
  ["s-expired", "user-c", expiredToken, now - 1, null],
  ["s-revoked", "user-c", revokedToken, now + 900, now]
]) sqlite.prepare("INSERT INTO sessions(id,user_id,token_hash,expires_at,revoked_at) VALUES(?,?,?,?,?)").run(id,userId,hash(token),expiresAt,revokedAt);

const api = "https://star-catcher-api.santacinema.workers.dev";
const origin = "https://santacinema.github.io";
const call = (path, token, options = {}) => worker.fetch(new Request(api + path, {
  ...options,
  headers: { Origin: origin, ...(token ? { Authorization: "Bearer " + token } : {}), ...(options.headers || {}) }
}), { DB });
const safeSave = (completed = 4, bestScore = 125) => ({
  schemaVersion: 1,
  progress: { galaxy: { completed, selectedWorldId: "first-flight" } },
  settings: { graphicsQuality: "auto" },
  statistics: { bestScore }
});
const put = (token, baseVersion, save, clientSaveId = "test-client-01") => call("/api/save", token, {
  method: "PUT", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ schemaVersion: 1, baseVersion, clientSaveId, save })
});

try {
  let response = await worker.fetch(new Request(api + "/api/save", { method: "OPTIONS", headers: { Origin: origin, "Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "authorization,content-type" } }), { DB });
  assert.equal(response.status, 204, "PUT preflight is accepted");
  assert.match(response.headers.get("Access-Control-Allow-Methods") || "", /PUT/);
  response = await call("/api/save", null);
  assert.equal(response.status, 401, "anonymous read is denied");
  response = await call("/api/save", expiredToken);
  assert.equal(response.status, 401, "expired session is denied");
  response = await call("/api/save", revokedToken);
  assert.equal(response.status, 401, "revoked session is denied");

  response = await call("/api/save", tokenA);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, save: null, version: 0, updatedAt: null });

  response = await put(tokenA, 7, safeSave(8, 999));
  assert.equal(response.status, 409, "nonzero version cannot create a missing save");
  assert.equal((await response.json()).version, 0);
  response = await call("/api/save", tokenA);
  assert.equal((await response.json()).save, null);

  response = await put(tokenA, 0, safeSave(4, 125));
  assert.equal(response.status, 200);
  const created = await response.json();
  assert.equal(created.version, 1);

  response = await put(tokenA, 0, safeSave(8, 999));
  assert.equal(response.status, 409, "base version zero cannot overwrite an existing save");

  response = await call("/api/save", tokenA);
  assert.equal(response.status, 200);
  const loaded = await response.json();
  assert.equal(loaded.version, 1);
  assert.deepEqual(loaded.save, safeSave(4, 125));

  response = await put(tokenA, 1, safeSave(5, 150), "client-02");
  assert.equal(response.status, 200);
  assert.equal((await response.json()).version, 2);

  response = await put(tokenA, 1, safeSave(8, 9999));
  assert.equal(response.status, 409, "stale writes conflict");
  const conflict = await response.json();
  assert.equal(conflict.code, "SAVE_VERSION_CONFLICT");
  assert.equal(conflict.version, 2);

  response = await call("/api/save", tokenB);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).save, null, "another account cannot read this account's save");
  response = await put(tokenB, 0, safeSave(1, 0));
  assert.equal(response.status, 200);
  response = await call("/api/save", tokenA);
  assert.equal((await response.json()).save.progress.galaxy.completed, 5, "account B cannot overwrite account A");

  response = await call("/api/save", tokenA, { method: "PUT", headers: { "Content-Type": "application/json" }, body: '{"schemaVersion":1,"baseVersion":2,"clientSaveId":"x","save":{"__proto__":{"polluted":true}}}' });
  assert.equal(response.status, 400, "prototype-pollution key rejected");
  response = await put(tokenA, 2, ["not", "an", "object"]);
  assert.equal(response.status, 400, "array save rejected");
  response = await call("/api/save", tokenA, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ schemaVersion: 1, baseVersion: 2, clientSaveId: "x", save: { ok: true }, extra: true }) });
  assert.equal(response.status, 400, "unknown envelope fields rejected");
  response = await put(tokenA, 2, {
    schemaVersion: 1,
    progress: { galaxy: { completed: 5, selectedWorldId: "first-flight" } },
    settings: { graphicsQuality: "auto" },
    statistics: { bestScore: 100 },
    currency: { credits: 999999, crystals: 999999 }
  });
  assert.equal(response.status, 400, "client-forged currency fields are rejected");
  response = await put(tokenA, 2, {
    schemaVersion: 1,
    progress: { galaxy: { completed: 5, selectedWorldId: "first-flight" } },
    settings: { graphicsQuality: "auto" },
    statistics: { bestScore: 100 },
    ships: { ownedSkins: ["mint", "astralTitan"], selectedSkin: "astralTitan" }
  });
  assert.equal(response.status, 400, "client-forged premium ownership is rejected");
  response = await put(tokenA, -1, { ok: true });
  assert.equal(response.status, 400, "negative base version rejected");
  response = await put(tokenA, 2, { value: "x".repeat(5000) });
  assert.equal(response.status, 400, "oversized string field rejected");
  response = await call("/api/save", tokenA, { method: "PUT", headers: { "Content-Type": "application/json" }, body: "{" });
  assert.equal(response.status, 400, "malformed JSON rejected");
  response = await call("/api/save", tokenA, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ schemaVersion: 1, baseVersion: 2, clientSaveId: "x", save: { data: "z".repeat(66000) } }) });
  assert.equal(response.status, 413, "oversized request rejected");
  response = await worker.fetch(new Request(api + "/api/save", { headers: { Origin: "https://evil.example", Authorization: "Bearer " + tokenA } }), { DB });
  assert.equal(response.status, 403, "wrong origin rejected");

  const concurrent = await Promise.all([
    put(tokenA, 2, safeSave(6, 200), "parallel-a"),
    put(tokenA, 2, safeSave(7, 250), "parallel-b")
  ]);
  assert.equal(concurrent.filter(item => item.status === 200).length, 1, "exactly one concurrent writer wins");
  assert.equal(concurrent.filter(item => item.status === 409).length, 1, "the other concurrent writer gets conflict");
  const finalRead = await call("/api/save", tokenA);
  assert.equal((await finalRead.json()).version, 3);

  console.log("PASS: cloud-save migration idempotency; auth/expiry/revocation; empty read; create/read/update; version increments; stale conflict; account isolation; invalid schema/body; size limits; origin rejection; concurrent compare-and-swap.");
} finally {
  sqlite.close();
}

