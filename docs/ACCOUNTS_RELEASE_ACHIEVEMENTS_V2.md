# Accounts release checkpoint 11 — achievement sync v2 candidate (2027-01-02)

**Isolated draft PR #49, not deployed.** Responds to the owner's phone report at checkpoint 181aec8: all levels restored, achievements/credits/crystals absent.

- The v2 non-economic snapshot adds six known achievement IDs and non-negative integer cumulative crystal/gold counters; these are cosmetic progress counters, **not spendable balances**. The whitelist still rejects all economic and premium fields. Legacy v1 reads remain supported; v1 cannot overwrite a v2 row, even with its current CAS number. No D1 migration needed.
- Restore writes and rolls back the fourth local key with the existing backup/journal, restores the in-memory achievement state and refreshes the HUD. The crystal migration must already be complete; no crystal or credit balance is derived from the cumulative counters. The existing original game HTML is still untouched.
- A legacy v1 snapshot has unknown achievements. Empty local achievement data can safely restore it; **nonempty local achievements block legacy restore**, even for a matching v1 owner marker, because that marker did not cover achievements. Only explicit same-account/unowned upload can introduce those achievements to cloud; foreign owners remain blocked. An unchanged restored v1 snapshot does not auto-upgrade on an autosave tick. UI displays actual achievement count or “Нет в старом снимке”, and explains the block.
- Actual current test snapshot on D1 remains v1, version 6, 8/8, record 434; its missing achievements cannot be reconstructed from level or score. Preserve the original PC browser profile; after a reviewed version-compatible stage deployment, the owner can explicitly upload from that profile, not from the empty mobile device.

## Verification

- 26/26 selected Node tests passed (projection, coordinator, build, disposable native D1 worker, positive and negative provider/session/save scenarios), including v2 transfer, downgrade conflict, economic-field rejection, account isolation and rollback.
- First real Yandex browser mock-cloud playtest passed (21.43s). Review exposed a legacy-owner risk; strengthened migration policy so existing nonempty v1-era local achievements require explicit adoption. Rechecked 17/17 targeted projection/coordinator tests; final browser playtest including the legacy UI block passed (21.13s, zero runtime errors). Browser restored synthetic achievement IDs and counters on a fresh independent local profile, validated no changes to credits/crystal balance during restore, and autosaved a third achievement via actual 15-second timer.
- Final screenshots: E:\AI-Projects\star-catcher-achievement-v2-QA-20270102-final. Browser is local Yandex, mock identities/cloud only; no actual Poco test of this change yet.

## Remaining

Do not deploy the candidate until rollback compatibility is addressed: an older deployed Worker only parses v1 and cannot read v2 rows; preserve version-6 data and do not roll back to incompatible code after a v2 upload. Keep separate stage deployment and both OAuth flags disabled until the controlled test. Wallet, ships, inventory, module uses, upgrades, paid ownership and all real payments remain excluded; safe server-side economy is the next development gate. Do not equate cosmetic achievement transfer with anti-cheat or actual trusted awards. Main and production untouched.
