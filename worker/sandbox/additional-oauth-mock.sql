-- Local native D1 tests ONLY. Not part of either deployable migration set.
CREATE TABLE additional_oauth_fixture (marker TEXT PRIMARY KEY CHECK(marker='local-mock-only-v1'));
INSERT INTO additional_oauth_fixture VALUES ('local-mock-only-v1');
CREATE TABLE additional_oauth_states (
 state_hash TEXT PRIMARY KEY, provider TEXT NOT NULL CHECK(provider IN ('google','vk')),
 cookie_hash TEXT NOT NULL, browser_challenge TEXT NOT NULL, pkce_verifier TEXT NOT NULL,
 nonce TEXT NOT NULL, client_id TEXT NOT NULL, redirect_uri TEXT NOT NULL,
 link_user_id TEXT, link_session_hash TEXT, expires_at INTEGER NOT NULL,
 CHECK((link_user_id IS NULL) = (link_session_hash IS NULL))
);
CREATE INDEX additional_oauth_state_expiry ON additional_oauth_states(expires_at);
CREATE TABLE additional_oauth_link_tickets (
 ticket_hash TEXT PRIMARY KEY, provider TEXT NOT NULL CHECK(provider IN ('google','vk')),
 subject TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 session_hash TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE INDEX additional_oauth_link_expiry ON additional_oauth_link_tickets(expires_at);
CREATE TABLE additional_oauth_login_tickets (
 ticket_hash TEXT PRIMARY KEY, provider TEXT NOT NULL CHECK(provider IN ('google','vk')),
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL
);
CREATE INDEX additional_oauth_login_expiry ON additional_oauth_login_tickets(expires_at);
