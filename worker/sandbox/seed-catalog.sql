-- Sandbox only. Test catalogue: no real payment or grant.
INSERT INTO payment_products(sku,entitlement_id,amount_minor,currency,active)
VALUES ('astral_titan','astralTitan',49900,'RUB',1)
ON CONFLICT(sku) DO NOTHING;
