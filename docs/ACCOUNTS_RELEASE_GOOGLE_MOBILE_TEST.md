# Accounts release checkpoint 10 — real mobile restore, partial scope (2027-01-02)

**Isolated release-preview only; not production-ready.** Draft PR #49 at `025044b4bff2d08c3cbff9f8fa404bcc5eac9439`. Main verified at `0f99ce55c7572bbdad2b483df4a48f98ecc3291f`.

## Live observations

- After the owner requested the next step, the bounded test preflight initially stopped without deploying anything. The standalone preflight then succeeded and the guarded retry verified the exact dedicated D1, existing Google credentials (names only), disabled flags, current Git checkpoint and expected snapshot.
- Before enabling: one stage user, one Google identity, zero other identities, one save, zero active Google sessions, version **6**, stages **8/8**, best score **434**.
- Temporarily activated only the previously reviewed Google stage version `967ab5c1-2eeb-4d89-bb06-c3f13aeaff52`. The real HTTPS provider discovery returned Google enabled, Yandex disabled. No new code/credentials deployed.
- The owner was instructed to sign in using the same Google account on their actual Poco X6 Pro, compare and restore instead of uploading. The owner reported success and specifically confirmed all levels opened; the owner also reported no credits or crystals and zero achievements, and accidentally enabling autosave. The phone display of best score 434 was not separately confirmed; the database value is confirmed. No claim of independent visual inspection of the phone.
- Stopped the bounded window on the owner's completion report. Rollback and disabled preflight succeeded, process exited 0. Read-only D1 aggregate after rollback: one stage user, one Google identity, zero other identities, one save, one active Google session, **same version 6, 8/8, 434**. Snapshot version did not advance. New Google and Yandex sign-ins disabled. The live session can expire normally. No save mutation or deletion was performed by the operator tooling.

## Scope of restore and release blocker

The existing non-economic v1 schema intentionally allows only galaxy completion/selected world, best score and graphics. The browser bridge and server reject any additional wallet, crystal, achievement, ownership, upgrades or inventory payload. Therefore the owner-observed missing data is an **unfinished product requirement**, not proof of a failed level restore or damage caused by the accidental autosave toggle. The verified PC-to-phone result covers level restoration only, not a complete account. Do not mark the overall migration or production release complete.

Preserve the original PC browser profile and its local economic and achievement data; do not clear localStorage or overwrite the cloud snapshot. No fabricated conversion of score to balance.

## Next gate — complete account progression

- Inventory all existing storage keys and gameplay read/write paths. Include credits, crystal balance, achievement IDs and counters, selected/owned ships, ship ability upgrades, persistent/temporary modules and remaining uses. Keep migration markers distinct from user progress.
- Design separately versioned authenticated persistence with server-side validation, single-account isolation and CAS. Do not simply expand the current v1 payload to accept arbitrary client-supplied currency, ownership or paid entitlements. Real-money ownership must remain authoritative and inaccessible to client save uploads. Plan legitimate game-earned asset mutation, duplicate reward/spend prevention, safe legacy import with explicit policy and account ownership, and guest behavior.
- Consider a separately validated non-economic achievement projection, accounting for the legacy winner and crystal migration coupling; never derive a player's balance from cumulative achievement counters. Preserve existing local data and backup/rollback behavior.
- Test mock/synthetic data for complete state, purchase/spend/reward replay, stale versions, account switching, restore interruption, and rejection of forged premium ownership. Then deploy only to isolated preview after review and use a separate test account for full PC-to-Poco transfer (balances, achievements, ships and upgrades). No real payments, production, main, VK or new levels changed.

The release remains a draft until complete account transfer and the remaining OAuth gates are verified. No personal identifiers or secret values are included.
