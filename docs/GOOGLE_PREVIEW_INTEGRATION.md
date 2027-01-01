# Google test preview integration — 2027-01-01

Baseline `33601c55246c8e893faac5b7ee69bad8e338c429`, isolated branch, draft PR #48.
The Google Cloud project `star-catcher-test` has an External audience, status
Testing, one confirmed test user and a separately registered web OAuth client.
The client JSON on the authorized home PC matched the exact callback; no client
ID or secret is included in this repository/record.

## Candidate

- An explicit alternate entry `worker/google-oidc-candidate/google-entry.mjs`
  wraps the existing sandbox entry and delegates all Yandex, save and payment
  paths untouched. New paths: GET /auth/google/start, GET /auth/google/callback,
  POST/OPTIONS /api/auth/google/exchange. Exact preview/API hosts, no production
  DB binding, explicit sandbox/preview/Google flags, sandbox marker and Google
  schema marker must all match before exposing Google. Disabled provider
  discovery retains the existing Yandex response. Login buttons are preview-only.
- Separate local D1 migration `google-schema.sql` creates a Google state and
  ticket table. A browser-specific random cookie, state digest, nonce, PKCE
  verifier, client ID and browser challenge bind the transaction. Atomically
  consume state (600 s) and proof-bound ticket (90 s). The provider is checked
  before issuing a ticket; account creation only occurs after exchange. Rate
  limits share the existing table in separate scopes. The independent Google
  ticket cannot be exchanged by the Yandex route.
- The existing unique provider/subject identity and session schema are reused;
  session lifetime 900 s, token hash only in D1, access token only in memory.
  No email merge; no linking or payment privileges added. Existing preview
  save-owner/conflict/explicit transfer controls remain in effect. The preview
  scrubs the callback fragment and one-time sessionStorage proof before exchange.
  Google button remains hidden until server readiness; no auto-save opt-in.
- Real Google network adapter uses pinned JOSE dependency from the previous
  checkpoint; the route tests inject provider responses, not real secrets.

## Verified locally

Native isolated Miniflare D1 test suite: 4 passed (parent + 3 grouped subtests).
Verified fail-closed routing, marker/host/flag/Origin checks, browser/PKCE binding,
rate limits, provider failure, state/ticket expiry, atomic replay, different
provider identities even with same subject, no account until ticket consumed,
separate Yandex exchange, stable repeated Google subject, existing /api/me,
/api/save and /api/logout behavior. Native tests used ephemeral fixture DB.

Focused preview tests: 13 passed covering client, panel, and preview build,
including existing owner/restore/expiry/autosave regressions and distinct Google
exchange/fragment handling. One further focused test passed for Google button
visibility/availability. No old live autosave or phone verification repeated.
Actual Google authorization and live D1 have not been tested with this candidate.

## Activation checklist (not automatic)

1. Verify Wrangler authentication/permissions and independently confirm the
   target named **star-catcher-sandbox-api**, existing deployment and its
   SANDBOX_DB binding to **star-catcher-sandbox-db**. Verify the exact sandbox
   marker and database UUID with read-only checks; never touch production.
2. Build the alternate Worker entry with Wrangler dry-run and preview static
   bundle with the existing script. Check artifact syntax and hash. Confirm
   compatibility date, existing variables/secrets, other bindings, routes and
   deployment settings; keep existing variables/secrets (`keep_vars`), and
   avoid provisioning any new resources. Retain prior deployment versions.
3. Apply the additive SQL only to the independently verified sandbox D1.
   Keep SANDBOX_GOOGLE_ENABLED false until schema and Worker are confirmed.
   Configure separate client ID and encrypted SANDBOX_GOOGLE_CLIENT_SECRET
   directly from the validated local JSON using stdin to Wrangler/official
   dashboard, not command arguments, source, chat, logs or unencrypted vars.
4. Deploy only the two isolated Workers; verify health and Google disabled
   behavior, existing account APIs, then explicitly enable only the sandbox
   Google flag and check the exact authorization redirect.
5. The user must personally complete the Google consent step in Yandex Browser.
   First confirm the new account is empty and no automatic writes occur; never
   upload the user's existing local progress without deliberate confirmation.
   Real Poco X6 Pro transfer and authenticated account linking remain separate.

## Home-PC build checkpoint (2027-01-01)

- Wrangler 4.177.0 dry-run of the alternate Google entry succeeded (105.32 KiB
  upload estimate, 26.46 KiB gzip, no bindings, no upload).
- Portable preview and bundled API passed syntax checks. Local build artifacts
  remain outside the repository. No OAuth JSON, keys, or tokens were committed.
- Wrangler `whoami` reported authorization required. Real deployment, sandbox
  D1 migration, Google flag activation and end-to-end Google consent remain
  blocked on personal Cloudflare CLI authorization and subsequent target checks.
