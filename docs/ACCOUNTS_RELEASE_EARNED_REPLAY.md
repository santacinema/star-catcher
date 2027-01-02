# Release accounts: deterministic earned-reward candidate

Date: 2027-01-02. Isolated draft PR #49, not deployed.

## Evidence

- Shared `src/cloud-save/release-run-replay.mjs`: fixed 60 Hz simulation, server-owned issued spec and seeded gameplay RNG separate from presentation effects. Accepts only direction, quantized absolute pointer aim and ability activation. Stages, ship and module candidates, damage, score, rewards, achievements and trusted continuation are computed from the simulation. All eight stage targets, durations, spawn-pressure and speed parameters are checked against the existing catalog/progression; this is not yet a full rendered-game parity claim.
- `release-run-recorder.mjs`: records input frames; pauses clear held inputs, elapsed gaps are bounded, incomplete proof rejected, returned frames and issued spec cannot mutate the recording. Only run ID and input frames are submitted.
- D1 adapter: explicitly opt-in `replayRuns:true` plus authenticated session; server-issued random seed, one active run, 300 s expiry, server-owned ship and consumable modules, CAS, valid prior carry, server-enforced minimum elapsed runtime and proof digest. Atomic credit/receipt, repeat identical proof idempotent, changed proof and other accounts rejected, revoked and expired sessions cannot finish. No live HTTP route or enabled flag added.
- Targeted Node suite: 9/9 passed after the module move (five replay, three recorder, one local D1). Before the move, related earned D1/auth regression tests also passed. Local disposable D1 scenario: two verified stage-one runs earned 30 credits and 2 crystals, then the earned 30 credits purchased Phoenix. No real account data.
- Real installed Yandex Browser, isolated headless profile, local test server, synthetic recorder pilot: `PASS_BROWSER_REPLAY`; 972 frames, completed stage 1, 15 credits, 1 crystal, 8 stars, score 32, achievements first/combo/clean, zero runtime errors. Server Node replay independently reproduced this result. This is browser-module parity, not a human playtest, mobile test, live OAuth or full rendered-game integration.
- Commands:
  - `node --test src/cloud-save/tests/release-run-recorder.test.mjs worker/release/tests/release-run-replay.test.mjs worker/release/tests/release-run-replay-d1.test.mjs`
  - `node scripts/playtest-release-ui-yandex.mjs <new-temp-output-dir> --replay-proof`

## Remaining release gates

1. Connect the deterministic presentation/input adapter to actual gameplay under an isolated opt-in flag; verify the existing rendering, timing, controls, sound, levels, collision behavior, ability upgrades and replay against full gameplay. The existing game uses different frame timing; the candidate is not yet a replacement.
2. Expose bounded, authenticated run issue/finish routes only in the isolated release candidate; test expiry, conflict, logout and no duplicate reward. Do not treat replay as an anti-bot guarantee.
3. Review migration and rollback across legacy cloud progress, authoritative earned economy and achievements; never accept arbitrary client credit/crystal balances, premium ownership or paid grants.
4. Only after full integrated preview testing, verify actual Yandex and Google sessions and independent PC/Poco X6 Pro restoration of progress, achievements, currency and purchases. The earlier real phone test restored levels only; full transfer is not passed.
5. Keep PR draft and main, production/real databases, OAuth keys, payments, personal saves, VK and additional levels unchanged until separately approved and verified.
