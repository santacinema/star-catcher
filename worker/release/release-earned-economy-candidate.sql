-- DISPOSABLE D1 tests only. Not part of release schema/migration or deployment.
CREATE TABLE release_earned_economy_marker (marker TEXT PRIMARY KEY CHECK(marker='star-catcher-earned-economy-candidate-v1'));
CREATE TABLE release_earned_economy_candidate (
 user_id TEXT PRIMARY KEY REFERENCES release_users(id),
 state_json TEXT NOT NULL CHECK(json_valid(state_json)),
 version INTEGER NOT NULL CHECK(version>=0),
 last_operation TEXT
);
CREATE TABLE release_earned_receipts_candidate (
 user_id TEXT NOT NULL REFERENCES release_users(id),
 operation_key TEXT NOT NULL,
 fingerprint TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>=1),
 effect_json TEXT NOT NULL CHECK(json_valid(effect_json)),
 PRIMARY KEY(user_id,operation_key),
 UNIQUE(user_id,version)
);

INSERT INTO release_earned_economy_marker VALUES ('star-catcher-earned-economy-candidate-v1');
