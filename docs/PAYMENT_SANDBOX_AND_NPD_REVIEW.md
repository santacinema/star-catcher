# Payment sandbox milestone

Date: 2026-12-29  
Branch: `feature/universal-accounts-foundation`  
Status: isolated test prototype only; not connected to the game or live Worker.

## What this prototype proves

- The browser submits only a product SKU and an idempotency key; it cannot set the price.
- The server-side test catalog currently contains one illustrative item: `astral_titan`, priced at 49,900 kopecks (499.00 RUB). This is a test value, not an approved retail price.
- Creating an order does not grant ownership. The order remains `pending`.
- A separate explicit sandbox confirmation is required before the `astralTitan` entitlement is granted.
- Duplicate order requests and duplicate sandbox payment events are idempotent.
- Entitlements are isolated by internal user ID.
- The sandbox must be explicitly enabled when instantiated.

## Critical limitations

This is an in-memory unit-test model. It has no durable database, HTTP route, payment provider, signature verification, refunds, chargebacks, tax receipts, or real payment capability. It must never be imported by the live Worker or game client. Its in-memory maps do not prove concurrency safety or production transaction guarantees.

The next engineering stage, after this model is reviewed, is a separate D1 schema and repository-level integration tests on an isolated SQLite database. Do not deploy or migrate production D1.

## Self-employment / NPD review before accepting money

The user is an ordinary employee under an employment contract at a state/municipal institution, not a state or municipal civil servant. Employment alone does not disqualify an individual from NPD. The official FNS NPD FAQ excludes state and municipal officials' income (except residential rent), but this is distinct from an ordinary employee's salary.

FNS states that NPD can cover a person's own goods, work, services and property rights, subject to statutory exclusions and the RUB 2.4m annual cap. The exact civil-law classification of a paid in-game ship/entitlement (for example, access/use right to original game content versus a different digital-service arrangement) must be confirmed before launch. The developer must be the actual seller and must not inadvertently act as an agent/commission intermediary in a way prohibited by NPD rules.

Robokassa's current public pages state that it serves self-employed sellers and supports digital goods including software, licences, subscriptions and game keys, and that foreign-card proceeds are converted and paid in RUB. This is not a legal or underwriting approval for this specific game/contract model. Obtain written confirmation from Robokassa that (a) a self-employed individual may sell permanent in-game entitlements for their own game, (b) the proposed offer/contract wording is accepted, (c) receipt generation and NPD reporting are correctly handled, and (d) foreign-card payments are enabled for the seller's account and target countries.

Official references checked 2026-12-29:
- FNS NPD overview: https://npd.nalog.ru/
- FNS NPD FAQ: https://npd.nalog.ru/faq/
- Robokassa digital goods: https://robokassa.com/solutions/business/cifrovye-tovary/
- Robokassa foreign cards: https://robokassa.com/payments/payment-method/inostrannye-karty/
- Robokassa tariffs: https://robokassa.com/payments/tarify/

No real payment is enabled by this milestone. No production Worker, production D1, main branch, live game, or user tax status has been changed.
