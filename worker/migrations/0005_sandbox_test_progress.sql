-- SANDBOX ONLY. Untrusted playtest data, never used by wallet, payment, or entitlement services.
CREATE TABLE IF NOT EXISTS sandbox_test_progress (
 user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 save_json TEXT NOT NULL,
 version INTEGER NOT NULL CHECK (version >= 1),
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
