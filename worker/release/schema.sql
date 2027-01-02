-- Dedicated, new, disposable release-preview D1 only. Never apply to existing D1.
-- Prefix every table to prevent collisions with preview and production data.
CREATE TABLE release_users (id TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE release_identities (provider TEXT NOT NULL CHECK(provider IN ('yandex','google')),
 subject TEXT NOT NULL,user_id TEXT NOT NULL REFERENCES release_users(id),PRIMARY KEY(provider,subject));
CREATE TABLE release_sessions (token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES release_users(id),
 expires_at INTEGER NOT NULL,revoked_at INTEGER);
CREATE INDEX release_session_expiry ON release_sessions(expires_at);
CREATE TABLE release_oauth_states (state_hash TEXT PRIMARY KEY,provider TEXT NOT NULL,client_id TEXT NOT NULL,
 cookie_hash TEXT NOT NULL,browser_challenge TEXT NOT NULL,nonce TEXT NOT NULL,pkce_verifier TEXT NOT NULL,expires_at INTEGER NOT NULL);
CREATE INDEX release_state_expiry ON release_oauth_states(expires_at);
CREATE TABLE release_login_tickets (ticket_hash TEXT PRIMARY KEY,provider TEXT NOT NULL,client_id TEXT NOT NULL,
 subject TEXT NOT NULL,expires_at INTEGER NOT NULL);
CREATE INDEX release_ticket_expiry ON release_login_tickets(expires_at);
CREATE TABLE release_saves (user_id TEXT PRIMARY KEY REFERENCES release_users(id),save_json TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>=1),updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE release_rate_limits (scope TEXT NOT NULL,key_hash TEXT NOT NULL,window_start INTEGER NOT NULL,
 request_count INTEGER NOT NULL,PRIMARY KEY(scope,key_hash));
CREATE TABLE release_identity (marker TEXT PRIMARY KEY CHECK(marker='star-catcher-release-preview-v1'));
-- Marker last; no marker in either original environment.
INSERT INTO release_identity VALUES ('star-catcher-release-preview-v1');
