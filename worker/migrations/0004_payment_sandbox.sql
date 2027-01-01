-- Candidate only. Do not apply to production D1 without explicit approval.
CREATE TABLE IF NOT EXISTS payment_products (
  sku TEXT PRIMARY KEY,
  entitlement_id TEXT NOT NULL UNIQUE,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL CHECK (currency = 'RUB'),
  active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS payment_orders (
  order_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  sku TEXT NOT NULL REFERENCES payment_products(sku) ON DELETE RESTRICT,
  entitlement_id TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL CHECK (currency = 'RUB'),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','cancelled','refunded')),
  idempotency_key TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'sandbox' CHECK (provider IN ('sandbox','robokassa','cloudpayments')),
  provider_payment_id TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  paid_at TEXT,
  refunded_at TEXT,
  UNIQUE (user_id, idempotency_key),
  UNIQUE (provider, provider_payment_id)
);
CREATE INDEX IF NOT EXISTS idx_payment_orders_user_created ON payment_orders(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS payment_events (
  event_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('sandbox','robokassa','cloudpayments')),
  order_id TEXT NOT NULL REFERENCES payment_orders(order_id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL CHECK (event_type IN ('payment_succeeded','payment_cancelled','payment_refunded')),
  payload_hash TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS player_entitlements (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  entitlement_id TEXT NOT NULL,
  source_order_id TEXT NOT NULL UNIQUE REFERENCES payment_orders(order_id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked')),
  granted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at TEXT,
  PRIMARY KEY (user_id, entitlement_id)
);
CREATE INDEX IF NOT EXISTS idx_entitlements_user_status ON player_entitlements(user_id, status);