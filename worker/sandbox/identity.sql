-- Sandbox only: additional binding guard. Never create this marker in production.
CREATE TABLE IF NOT EXISTS sandbox_identity (
  marker TEXT PRIMARY KEY CHECK(marker='star-catcher-sandbox-v1')
);
INSERT INTO sandbox_identity(marker) VALUES ('star-catcher-sandbox-v1')
ON CONFLICT(marker) DO NOTHING;
