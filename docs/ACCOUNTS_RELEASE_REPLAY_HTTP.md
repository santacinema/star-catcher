# Release accounts: isolated replay HTTP and verified profile checkpoint

2027-01-02; based on 63724cf. Isolated draft PR #49, not deployed.

## Implemented

- Test-injected factory + `RELEASE_EARNED_ECONOMY_ENABLED=true` + additional `RELEASE_EARNED_REPLAY_ENABLED=true` are all required for POST `/api/earned-economy/run/start`, POST `/api/earned-economy/run/finish`, GET `/api/earned-economy/profile`. Existing preview origin, identity and economy markers, bearer session, rate limits and D1 write-time session checks remain. Finish body limited to 32 KiB. No change to deployment entry/config, production or public game.
- Profile query returns wallet/inventory and verified progress as one authenticated SQL snapshot of committed replay receipts: completed stage, best score, crystals and gold collected, and six achievement IDs (crystal/gold thresholds derived from existing game). Legacy client save claims are NOT used for earned progress. No schema migration yet.
- Preview account client needs both explicit client capabilities (`earnedEconomy`, `earnedReplay`) and binds response to current session. Client submits only issue contract and recorded input frames, validates response and profile; normal bootstrap still disables this.
- Opt-in wallet controller owns run issuance, proof, verified profile reads, and shop mutual exclusion. On uncertain start or finish it retains the exact request/proof in memory only, with idempotent retry; applies verified profile only after successful read. Logout/change account invalidates pending work. Expiration clears active run and requires refresh; no proof persisted after page exit. Future UI must implement the atomic verified-profile bridge and display/retry/error controls.

## Verified

- 16 targeted tests passed after HTTP changes (routes, account and earned client, existing authenticated economy regression).
- After client guard and controller changes, 8 relevant tests passed: existing wallet/client regression, three lifecycle cases, and real disposable Miniflare D1 HTTP/client test.
- Synthetic account A completed stage 1: 15 credits, 1 crystal, best 32, level 1, first/clean/combo achievements. Independent session of A saw exact wallet and progress, account B remained at initial state. Replayed proof did not double count; changed proof, wrong origin/host, missing flags/factory/auth, oversize or forged payload, other account, locked stage, accelerated proof, revoked session and expiry rejected. A forged legacy v2 save was ignored by verified projection. Second stage start used previous verified carry.
- Mock controller tested lost start response, lost finish response, profile read loss, exact identical retries, expiry, too-fast denial, late start/finish and stale profile response after account switch. No live OAuth, real user balances, production writes, phone or actual rendered gameplay test.

## Next release gates

Connect shared fixed-step simulation and controller to the existing rendered game under explicit local opt-in only; preserve input, visuals, timing, all existing mechanics, guest save isolation, verified profile display. Run actual Yandex Browser gameplay + full restore with synthetic preview account. Decide legacy/migration policy and rollback; separately test live OAuth and real Poco X6 Pro synchronization. Main and payment routes remain unchanged; VK and new levels deferred.

**Titan pre-release art gate (user approved 2027-01-02):** after account/gameplay integration, create one original Blender source model of Astral Titan based on the existing design. Export lightweight transparent 2D renders and a short animation only; no runtime 3D model/engine. Preserve gameplay and premium ownership. Compare asset size, load time and frame performance in Yandex Browser and real Poco X6 Pro; use a static fallback. This is a required pre-main release step, not completed. See ROADMAP.md.
