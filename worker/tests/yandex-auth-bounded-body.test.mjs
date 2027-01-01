import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const workerSource = readFileSync(new URL("../worker-auth-hardened-candidate.js", import.meta.url), "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const sqlite = new DatabaseSync(":memory:");
sqlite.exec(`
CREATE TABLE users (id TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE auth_identities (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, provider TEXT NOT NULL, provider_subject TEXT NOT NULL, email TEXT);
CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at INTEGER NOT NULL, revoked_at INTEGER);
CREATE TABLE login_tickets (ticket_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE oauth_states (state_hash TEXT PRIMARY KEY, provider TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE auth_rate_limits (scope TEXT NOT NULL, key_hash TEXT NOT NULL, window_start INTEGER NOT NULL, request_count INTEGER NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(scope, key_hash));
CREATE TABLE player_saves (user_id TEXT PRIMARY KEY, save_json TEXT NOT NULL DEFAULT '{}', version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
`);
const DB = {
  prepare(sql) {
    const s = { sql, args: [], bind(...args) { this.args = args; return this; },
      first() { return sqlite.prepare(this.sql).get(...this.args) ?? null; },
      run() { return sqlite.prepare(this.sql).run(...this.args); } };
    return s;
  },
  batch(items) { return items.map(s => sqlite.prepare(s.sql).run(...s.args)); }
};
const env = { DB };
const api = "https://star-catcher-api.santacinema.workers.dev";
const origin = "https://santacinema.github.io";
const makeRequest = (body, headers = {}) => new Request(api + "/api/auth/exchange", {
  method: "POST", headers: { Origin: origin, "Content-Type": "application/json", ...headers }, body
});
const streamRequest = (chunks, headers = {}, onCancel = () => {}) => {
  let index = 0;
  const stream = new ReadableStream({
    pull(controller) {
      if (index < chunks.length) controller.enqueue(chunks[index++]);
      else controller.close();
    },
    cancel(reason) { onCancel(reason); }
  });
  return new Request(api + "/api/auth/exchange", {
    method: "POST", headers: { Origin: origin, "Content-Type": "application/json", ...headers },
    body: stream, duplex: "half"
  });
};
const send = request => worker.fetch(request, env);
const expectStatus = async (request, status) => {
  const response = await send(request);
  assert.equal(response.status, status, await response.text());
};
let checks = 0;

// Missing Content-Length cannot bypass the actual streamed byte cap.
await expectStatus(streamRequest([new Uint8Array(1500), new Uint8Array(600)]), 413); checks++;

// A deliberately false low Content-Length also cannot bypass the cap.
await expectStatus(streamRequest([new Uint8Array(1200), new Uint8Array(900)], { "Content-Length": "1" }), 413); checks++;

// A normal streamed request without Content-Length is parsed and reaches ticket validation.
let response = await send(streamRequest([new TextEncoder().encode(JSON.stringify({ ticket: "a".repeat(64) }))]));
assert.equal(response.status, 401, await response.clone().text()); checks++;

// Malformed JSON is rejected.
await expectStatus(makeRequest("{"), 400); checks++;

// Oversized declared length is rejected before the body is consumed.
await expectStatus(makeRequest("{}", { "Content-Length": "2049" }), 413); checks++;

// Reader cancellation occurs as soon as streamed bytes exceed the limit.
let cancelled = false;
const cancelRequest = streamRequest([new Uint8Array(2049), new Uint8Array([1])], {}, () => { cancelled = true; });
await expectStatus(cancelRequest, 413);
assert.equal(cancelled, true); checks++;

// A valid ticket exchange still works with a streamed body and no length header.
const ticket = "a".repeat(64);
const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ticket))), b => b.toString(16).padStart(2, "0")).join("");
sqlite.prepare("INSERT INTO users (id) VALUES (?)").run("bounded-body-user");
sqlite.prepare("INSERT INTO login_tickets (ticket_hash, user_id, expires_at) VALUES (?, ?, ?)").run(hash, "bounded-body-user", Math.floor(Date.now()/1000)+60);
response = await send(streamRequest([new TextEncoder().encode(JSON.stringify({ ticket }))]));
assert.equal(response.status, 200);
assert.equal((await response.json()).ok, true); checks++;

sqlite.close();
console.log("PASS: " + checks + " bounded streaming body assertions.");
