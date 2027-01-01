# Isolated D1 integration candidate

This is a test-only checkpoint. Nothing here authorizes a live payment or production deployment.

- `src/cloud-save/safe-sync.mjs`: narrow, non-economic projection, restore plan and explicit compare-and-swap upload. No automatic conflict resolution or device-local wallet migration.
- `worker/worker-auth-no-domain-candidate.js`: version 0 creates only if missing; nonzero versions update existing matching rows only.
- `worker/sandbox-worker.mjs`: explicitly enabled test entry point, isolated SANDBOX_DB binding, existing session verifier, owner-only order and active entitlement reads. No OAuth redirects, provider contacts, confirmation endpoint or deployment configuration.
- `worker/tests/native/`: Miniflare workerd/D1 tests, with synthetic users and sessions. Tests run Worker handlers in Node against an actual local D1 binding (not an HTTP-deployed Worker). No production data. Test-only server event grants Astral Titan after purchase.

Run from repository root:

```sh
node --test worker/tests/*.test.mjs src/cloud-save/tests/*.test.mjs
npm install --no-save --no-package-lock --ignore-scripts miniflare@5.20261217.1
node --test worker/tests/native/*.test.mjs
```

Local integration verifies price snapshot and races, event replay, rollback, account-specific entitlement, two sessions for one account, revoked session isolation, first-write and stale version conflicts. It does not validate real Cloudflare deployment, Yandex browser OAuth, external payment providers, receipt/refund flow, or game UI. The test price (499 RUB) is not a confirmed public price.

Only three local storage keys can be projected to this API: galaxy progression, best score, graphics. The remaining eight keys are intentionally excluded: achievements, credits, crystals, crystal migration marker, shop inventory, upgrades, store and temporary runs. Paid ownership stays server-controlled. A real device restore requires a reviewed UI, backup, explicit user choice and account-switch isolation.

Next gate: separate Cloudflare test environment, real OAuth callback configured for that environment, browser tests on PC/phone, game integration with conflict and network-error UX. No production migration or merge until those checks pass. Real provider onboarding and legal/receipt requirements remain separate.
