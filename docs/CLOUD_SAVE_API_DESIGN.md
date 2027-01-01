# Cloud-save API design (proposal)

Status: design only; not deployed and not wired into the game.
Target branch: `feature/universal-accounts-foundation`.

## Goals

- One game profile follows the same authenticated account across desktop and mobile browsers.
- Keep the existing 11 local game-storage keys intact as the local cache and recovery source.
- Never store access tokens, OAuth tickets, provider tokens, or session secrets in localStorage/sessionStorage.
- Prevent an older device from silently overwriting a newer cloud save.
- Keep the live game, default branch, deployed Pages site, Worker, and production D1 unchanged until separately reviewed and approved.

## Proposed API

All routes require the existing short-lived opaque Bearer access token, validated against the SHA-256 token hash in `sessions`. The user ID is derived only from the validated session; clients must never submit a user ID to select the save owner.

- `GET /api/save`: return the current user's save envelope, or `{ "save": null }` when no cloud save exists. Include the current integer `version` and `updatedAt`.
- `PUT /api/save`: create or replace the save only when the submitted `baseVersion` equals the server's current version. First save uses `baseVersion: 0`. A successful write increments the version and returns the new envelope.
- Version mismatch returns `409 Conflict` with the current server version and timestamp, but not the full save payload. The client must fetch and present a deliberate recovery/restore choice; it must not blindly retry with the new version.

No delete route in the first release. No arbitrary user/profile lookup route. No multi-slot or cross-account merge in v1.

## Save envelope

```json
{
  "schemaVersion": 1,
  "baseVersion": 0,
  "clientSaveId": "random-id-for-diagnostics",
  "save": {
    "progress": {},
    "settings": {},
    "ships": {},
    "upgrades": {},
    "currency": {},
    "achievements": {},
    "statistics": {}
  }
}
```

The inner object is a proposed normalized projection of the game's existing local state, not permission to accept arbitrary browser data. Before implementation, map every existing localStorage key to a typed field and define validation/defaults. Unknown fields and unsupported schema versions must be rejected or handled by an explicit migration; never evaluate or render submitted HTML.

## Storage model (proposal)

Add a dedicated table, separate from auth tables:

- `user_id` primary key and foreign key to `users(id)`
- `save_json` canonical validated JSON text
- `version` integer, monotonically increasing
- `schema_version` integer
- `updated_at` timestamp

Use a conditional SQL write/transaction so the version check and increment are atomic. Do not rely on a read-then-write sequence without a conditional update: two devices can save concurrently. The exact D1 migration must be authored only after reading the repository's current migration/schema files and checking naming/order conventions.

## Validation and abuse limits

- Require authenticated session; reject expired/revoked sessions.
- Bound request body before JSON parsing (reuse the existing bounded-reader pattern).
- Initial proposed maximum payload: 64 KiB; confirm against measured real game state before implementation.
- Validate JSON shape, field types, integer ranges, array lengths, string lengths, and allowed keys server-side.
- Apply per-user write throttling and general IP rate limiting; avoid logging payloads or bearer tokens.
- Return `Cache-Control: no-store`; do not enable credentialed cross-origin requests.
- Keep CORS limited to the exact game origin already configured.
- Do not trust client timestamps, user IDs, version numbers beyond the concurrency precondition, or currency/progression claims without schema validation.

## Client synchronization policy

1. On login, fetch cloud metadata/save. Do not upload local data automatically.
2. If cloud save is absent, offer an explicit one-time import of the current local progress.
3. If local and cloud saves both exist, compare versions and show a clear choice before either side is replaced. Preserve a local backup snapshot before any import.
4. After a successful cloud load, write the normalized values through the game's existing persistence functions; do not clear/rename the 11 current keys.
5. On each save, send the last server version as `baseVersion`. A `409` pauses automatic sync and requires conflict resolution.
6. If offline or the session expires, keep local gameplay working and queue no authenticated secret. Re-login before syncing.
7. Account linking must be completed and tested separately; never merge accounts merely because email addresses match.

## Required tests before implementation is considered ready

- Unauthenticated, expired, revoked, malformed, oversized, and wrong-origin requests.
- Save create/read/update; version increments; stale version returns 409.
- Two concurrent writes using the same base version: exactly one succeeds.
- User A cannot read or overwrite user B's save, including by tampering with request fields.
- Malformed JSON, unknown fields, unsupported schema version, oversized arrays/strings, and invalid numeric values.
- Existing localStorage keys remain unchanged; local-only play still works when API is unavailable.
- Client conflict handling does not silently overwrite either copy.
- Browser tests on desktop and mobile, including logout/login as a different account and expired-session recovery.

## Release gates

1. Read the actual D1 migration/schema files and map all 11 local keys to a versioned save schema.
2. Implement the save table and routes only on the feature branch, with isolated test database fixtures.
3. Add unit, concurrency, authorization, and regression tests; require CI green.
4. Browser-test on an isolated test deployment and test real OAuth separately.
5. Review migration, backup/restore, rate limits, payload size, CSP and privacy/logging.
6. Obtain explicit approval before applying any production D1 migration, deploying the Worker, changing Pages, or enabling cloud sync in the live game.

This document is an architecture proposal, not a claim that cloud saves are implemented or secure in production.

## Branch implementation status — 2026-12-29

The first server-side implementation now exists in `worker/worker-auth-no-domain-candidate.js` on this branch only:

- `GET /api/save` reads only the authenticated session owner's row.
- `PUT /api/save` validates a version-1 envelope and writes with a single SQLite/D1 `INSERT ... ON CONFLICT ... WHERE version = ? RETURNING` compare-and-swap statement.
- New rows start at version 1 (client `baseVersion: 0`); updates increment the version; stale writes return HTTP 409 with current version metadata.
- Reads and writes require the exact GitHub Pages Origin and a valid unexpired, non-revoked bearer session.
- Request streaming is capped at 64 KiB; the serialized save is capped at 60 KiB. Nested values have depth/node/array/object/string bounds and reject prototype-sensitive property names.
- CORS preflight explicitly allows PUT.
- Added idempotent `worker/migrations/0003_player_saves.sql` matching the existing `player_saves(user_id, save_json, version, updated_at)` layout.
- Added `worker/tests/cloud-save-api.test.mjs` for migration idempotency, session checks, read/write, account isolation, version conflicts, payload validation/limits, origin checks, preflight and concurrent compare-and-swap.

Important remaining gates:

- The API currently stores a validated JSON object but is not yet connected to the game's 11 localStorage keys. The exact mapping and import/conflict UI must be implemented and tested before any player data is synchronized.
- The migration has not been applied to the production D1 database. The existing production table was previously confirmed to exist; the new migration only ensures the table/index exist idempotently.
- The candidate Worker has not been deployed. Do not call these endpoints on the live service; production still does not expose them.
- Automated tests use an isolated in-memory SQLite fixture. They do not prove deployed Cloudflare D1 behavior or real OAuth-provider integration.
- Preserve the local-only game flow until client synchronization and browser tests are complete.

## Exact localStorage key inventory and proposed mapping — 2026-12-29

Reviewed directly against `game.js` on this branch. The current client has exactly these 11 distinct game-storage keys:

| Existing key | Current stored shape | Proposed cloud field | Treatment |
|---|---|---|---|
| `star-catcher-galaxy-v1` | Object: `completed` and `selectedWorldId` | `progress.galaxy` | Validate completed-world identifiers against the game's world catalogue; selected world is a valid catalogue ID. |
| `star-catcher-achievements-v1` | Object: `unlocked[]`, `crystals`, `gold` | `achievements` plus legacy reconciliation | Validate unlocked IDs against achievement definitions. Its `crystals` value is legacy input only; canonical crystal balance is the separate crystals key. |
| `star-catcher-best` | Non-negative numeric best score | `statistics.bestScore` | Parse as a finite, non-negative safe integer; preserve local numeric-string representation when writing back. |
| `star-catcher-credits-v1` | Non-negative numeric wallet balance | `currency.credits` | Keep separate from crystals until the game explicitly defines a conversion or unification rule. Never infer a conversion. |
| `star-catcher-crystals-v1` | Non-negative numeric crystal balance | `currency.crystals` | Canonical crystal balance used by the current wallet code. |
| `star-catcher-crystals-migrated-v1` | Migration marker string `"1"` | Local-only migration metadata | Do not sync as player progress; preserve unchanged on the device so the one-time local migration is not replayed. |
| `star-catcher-shop-v1` | Object: `owned[]`, `selected` | `ships.ownedSkins`, `ships.selectedSkin` | Validate all IDs against `skinDefs`; always retain the default `mint` skin as the client currently does. |
| `star-catcher-ship-upgrades-v1` | Object with `shadowGhost` and `starGuardian` integer tiers | `upgrades.ship` | Current tiers are clamped to 0–3. Do not invent tiers for other ships. |
| `star-catcher-store-v1` | Object: shield, magnet, engine, collector, scanner, stabilizer, chronometer, navGuide | `upgrades.store` | Validate each known field using the current per-field bounds in `game.js`; reject unknown keys. |
| `star-catcher-store-runs-v1` | Object: engine, collector, scanner remaining-use counts | `upgrades.storeRuns` | Validate integer counts 0–30. Preserve current first-load fallback behavior only as a documented migration rule. |
| `star-catcher-graphics-v1` | String enum: auto, high, balanced, low | `settings.graphicsQuality` | Accept only the four existing enum values. |

### Mapping decisions and unresolved semantics

- The eleven-key count includes the one-time crystal migration marker. That marker is device migration bookkeeping, not portable gameplay state; it stays local and is intentionally excluded from the cloud payload.
- The achievements object's embedded `crystals` field is a legacy source used by the one-time crystal migration. It must not overwrite `currency.crystals` after migration. During an explicit first import, reconcile it only when the canonical crystals key is absent, matching the existing client behavior.
- Credits and crystals remain separate balances. Their business meaning and any future conversion are not established by the current code.
- Galaxy completion IDs, selected world IDs, achievement IDs, and skin IDs must be checked against authoritative client/server allowlists derived from the game's definitions; do not accept arbitrary strings.
- The current game file does not establish a general-purpose cloud schema for every future field. New persisted keys require a schema-versioned migration and tests before release.
- The mapping is a review artifact only. It does not alter game code, localStorage, the API, migration state, production D1, Worker, Pages, or `main`.

### Next implementation checkpoint

Before connecting the client, add a pure serializer/deserializer with round-trip tests for all portable fields, explicit tests for missing/corrupt/legacy values, and a fixture proving the local-only migration marker is untouched. Then add an explicit user-confirmed first-import/conflict flow. Do not auto-upload on login, silently replace either copy, or deploy/apply a production migration as part of this checkpoint.


## Runtime catalog reconciliation — 2026-12-29

The game catalog and persistence code were re-read from `feature/universal-accounts-foundation` before client integration:

- `world-catalog.js` currently defines 6 world IDs: `first-flight`, `amethyst-depth`, `fire-frontier`, `ice-abyss`, `universe-heart`, `comet-belt`.
- It currently defines 8 ordered levels; the cloud mapper's `maxLevels` must therefore be 8 for this build.
- `game.js` defines 6 achievement IDs: `first`, `crystals`, `gold`, `clean`, `combo`, `winner`.
- The 8 ordinary in-game skins are `mint`, `gold`, `nebula`, `pulse`, `phantom`, `supernova`, `shadowGhost`, and `starGuardian`.
- `astralTitan` is marked premium in the game catalog and is intentionally excluded from ordinary client-owned skin data. Any real-money entitlement must be verified and represented by a separate server-authoritative entitlement flow; a client save must never grant it.
- Legacy game initialization synthesizes 10 remaining runs for each owned engine/collector/scanner module when the store-runs key is absent. The serializer now mirrors that exact fallback instead of silently turning those uses into zero.

These IDs and compatibility rules are reflected in the schema test fixtures. This is still a pure mapper/test milestone: no game UI integration, OAuth flow change, Worker deployment, D1 migration, or production data write has been performed. Before connecting the browser client, the server must validate allowed save fields and protect currency/entitlements against client-forged values.

## Server trust boundary — 2026-12-29

The Worker candidate now enforces a deliberately narrow version-1 allowlist: galaxy completion/selection, graphics quality, and best score only. It rejects all other top-level fields, including client-provided currency, achievements/reward counters, owned ships, upgrades, and any premium entitlement claim. World IDs, level range, graphics enum, and score type/range are checked server-side.

This is an intentional compatibility boundary: the current browser mapper still produces the broader local snapshot, so it must **not** be connected to this endpoint unchanged. The client integration must explicitly project only the accepted non-economic fields until the server-authoritative economy exists. Do not silently drop wallet or purchase data during restore.

Important security distinction: strict shape validation is not anti-cheat. Even accepted progress and score values can be modified by a hostile client; they are synchronized convenience state, not proof of legitimate play. Currency, reward balances, paid purchases, and premium ship entitlements must remain outside cloud-save writes until implemented as server-authoritative ledger/entitlement records with verified game events or payment-provider confirmation. A browser save must never grant `astralTitan`.

Tests now assert rejection of forged currency and premium-ownership fields. This remains branch-only code and isolated SQLite testing; no deployed Worker, production D1, or live game has been changed.
