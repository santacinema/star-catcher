-- Separate sandbox-only migration; verify sandbox_identity first. Never apply to production D1.
CREATE TABLE IF NOT EXISTS google_oauth_identity (marker TEXT PRIMARY KEY CHECK(marker='star-catcher-google-oauth-v1'));
CREATE TABLE IF NOT EXISTS google_oauth_states (
 state_hash TEXT PRIMARY KEY, cookie_hash TEXT NOT NULL, browser_challenge TEXT NOT NULL,
 nonce TEXT NOT NULL, pkce_verifier TEXT NOT NULL, client_id TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS google_oauth_states_expiry ON google_oauth_states(expires_at);
CREATE TABLE IF NOT EXISTS google_login_tickets (
 ticket_hash TEXT PRIMARY KEY, subject TEXT NOT NULL, client_id TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS google_login_tickets_expiry ON google_login_tickets(expires_at);
-- Marker last; readiness is false until all schema statements have been applied.
INSERT OR IGNORE INTO google_oauth_identity(marker) SELECT 'star-catcher-google-oauth-v1' FROM sandbox_identity WHERE marker='star-catcher-sandbox-v1';
