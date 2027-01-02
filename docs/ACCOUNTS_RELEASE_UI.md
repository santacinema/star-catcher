# Accounts release checkpoint 3 — isolated account UI (2027-01-02)

**Not deployed.** Continues draft PR #49 at parent
`eb39e525657c5275d700c302056389f5bacd2f6b`. This is a read-only
account interface candidate, not an enabled public account system.

## Changes

- A "Профиль пилота" modal in the generated release-preview game: guest play
  remains available, Yandex ID and Google buttons are enabled only by provider
  discovery; unavailable, loading, cancelled, expired and network-error states
  have clear messages. No password collection. Opaque internal account ID only.
- After login, explicitly request the cloud snapshot. Compare local and remote
  completed stages, best score and graphics preference, including an empty
  cloud. No writes, imports, automatic account association, wallet or inventory
  upload. Clear displayed snapshots on account change and logout.
- Keyboard-dismissable dialog, labelled controls, focus management and responsive
  layout. Transport has a ten-second timeout. Existing short-lived memory-only
  release account client and browser-bound exchange remain in use.
- Explicit build into a **new** directory; root game HTML stays byte-for-byte
  unchanged. The UI boots only on the reserved release-preview exact HTTPS URL
  and generated marker; neither a localhost query nor a public-game flag can
  enable real OAuth. The temporary Titan test unlock is disabled only in the
  generated release preview. Test drivers are not included in the output.
- No changes to main, content branch/PR #50, public game, live preview,
  production, Cloudflare resources, OAuth registrations, VK or payments.

## Verified

On DESKTOP-NI2B8MP, using local Node and the installed Yandex Browser with an
isolated temporary browser profile and synthetic progress:

- 12/12 focused Node tests passed (10 release-account-client regressions and two
  release-build tests). Syntax checks passed.
- Browser fixture: real game HTML and modal, mock provider availability,
  Yandex/Google return paths, local and remote snapshots (5/8 vs 4/8 stages,
  789 vs 456 record), empty cloud, provider-discovery failure and retry,
  disabled provider, cloud request failure, expiry, logout, Escape/focus return,
  default-hidden UI outside reserved host, test Titan disabled, no mutation
  of tracked local keys, no browser runtime errors.
- Desktop and 390×844 mobile emulation screenshots inspected. Shortened the
  Russian balanced graphics label to avoid awkward wrapping; repeated the
  browser fixture successfully on the final label. Screenshot evidence on home
  PC: `E:\AI-Projects\star-catcher-release-ui-QA-20270102-final`.
- Actual Google/Yandex OAuth, real D1 cloud read/write in this release contour,
  actual phone, public deployment and cloud transfer **not tested here**.
  Existing live-preview checks were not repeated.

To reproduce only when needed (Node 24):

```sh
node --test src/cloud-save/tests/release-account-client.test.mjs src/cloud-save/tests/release-ui-build.test.mjs
node scripts/build-release-preview.mjs --out NEW_DIRECTORY
node scripts/playtest-release-ui-yandex.mjs NEW_SCREENSHOT_DIRECTORY
```

Set YANDEX_BROWSER_PATH to the installed Yandex executable if necessary.
The browser test serves the output and separate fixture driver on ephemeral
loopback; it does not connect to real OAuth or cloud services.

## Next gate: safe local ownership and snapshot handoff

The game flushes its in-memory record during pagehide. A naive localStorage
restore followed by reload can therefore overwrite the newly restored record.
The fixture sets synthetic test storage before the *next* document initializes
rather than writing over a running game's state. Before any real restoration,
implement a coordinated safe handoff (backup, ownership/consent, stop autosave,
validate version, apply to game runtime or controlled reload, verify, rollback).
Do not conflate reading a snapshot with permission to overwrite progress.
Ownership, deliberate backup/restore and opt-in 15-second autosave are the
next isolated milestone; deploy only after further staging verification.
Continue to exclude economic state and competitive score claims. VK and
payments remain off; levels remain deferred.
