# Google live-preview activation checkpoint — 2027-01-01

Source commit: `e3cc7bd4d89057b6fd9d5888a780331d7bcc2a11`, branch
`feature/universal-accounts-foundation`, draft PR #48.
Both GitHub Actions runs 53163844745 and 53163838886 completed successfully.
Main was verified at `0f99ce55c7572bbdad2b483df4a48f98ecc3291f`.

## Isolation and deployment

- Wrangler 4.177.0 authorized by owner; secure Windows credential storage.
- Only `star-catcher-sandbox-api` and `star-catcher-preview` were targeted.
  Confirmed sandbox D1 UUID `cd7385c3-431f-47a2-bc53-14a4b268e8db` and
  `star-catcher-sandbox-v1` marker. The production database was not queried or
  mutated. Applied only the additive Google SQL; verified the Google marker and
  zero state/ticket rows immediately after migration.
- API baseline version `1fee0139-7d0f-4817-8b73-98f1cf906c8b`.
  Google disabled code version `611026b3-26ee-43ea-9c1d-fccdf5436815`.
  Google encrypted credentials, still disabled:
  `fed4f85c-6d38-4b0e-a78a-0fb5db496258`.
  Google enabled: `1c719d88-a1cb-4236-8f62-04eb765e3978`.
  Existing sandbox bindings, plain-text flags and existing Yandex secret name
  were retained. Only Google enable flag changed between final two versions.
- Frontend baseline `9199aec5-3bc9-4dac-9d44-f76c5d26a6c2`;
  deployed version `bfed2960-4ceb-432a-948d-b21f873c57c8`.
  No database bindings; live HTML byte-matched the verified build.
- Validated test Google OAuth JSON locally and transferred both client ID and
  secret through stdin to Wrangler encrypted secret bindings. No values printed
  or committed. An intermediate empty-secret version was caught by metadata
  verification and never deployed; corrected the script, verified both
  encrypted bindings. No production or real Yandex OAuth keys changed.

## Verified live, without signing in as the owner

- Sandbox health OK, Yandex provider still reported ready.
- Unauthenticated /api/me returned 401; disabled Google returned 404.
- With Google activated, provider discovery returned Yandex and Google true.
- Missing Google challenge returned 400. A synthetic random browser challenge
  produced 302 to the pinned Google authorize endpoint, expected redirect URI,
  openid scope, response type code, S256 PKCE, nonce, state and Secure/HttpOnly/
  SameSite=Lax cookie. This left only a short-lived synthetic OAuth state;
  it did not create an account, session or save. It expires automatically.
- Temporary DNS failures resolved on retry; no DNS settings changed.

## Remaining / rollback

Actual Google consent, authorization-code/ID-token exchange, new profile,
cross-session save transfer and Poco X6 Pro remain unverified. No automatic
progress upload was initiated; no user's existing progress was overwritten.
Authenticated account linking and VK ID remain separate work. Payments remain
unchanged. To disable Google, redeploy sandbox API version
`fed4f85c-6d38-4b0e-a78a-0fb5db496258` only. The additive schema can remain.
If frontend rollback is required, redeploy baseline preview version above.
Never target production.

## Real Google round trip — home PC, Yandex Browser

The owner personally approved Google's account verification on the phone.
The test game returned to its original preview origin, displayed “Вы вошли.”
and “Облачного сохранения пока нет (версия 0).” The manual “Проверить облако”
button was invoked once and returned the same empty version 0. Autosave remained
paused; no Save/Restore button, payment route, or progress write was invoked.
This verifies actual Google authorization, code/ID-token verification,
browser-bound ticket exchange, authenticated session, and cloud read in the
published isolated preview (not only mock responses).

Read-only D1 aggregate verification (no identifiers, email, token, or save
contents retrieved): sandbox marker correct, Google identity count 1,
Google/Yandex shared-user count 0, Google non-null-email count 0, Google full
progress rows 0, Google safe-save rows 0, Google active sessions 1, Google
active paid entitlements 0. D1 reported rows_written=0.

Not yet verified: a real Google repeat authorization/independent session with
an actual saved snapshot and transfer on Poco X6 Pro. Do not copy the owner's
existing local progress; use a separate disposable/synthetic test profile for
write tests or obtain an explicit choice of which progress to transfer.
Minor UI follow-up: the existing session-expiry message still names only
Yandex ID; make it provider-neutral in a future focused preview update.
