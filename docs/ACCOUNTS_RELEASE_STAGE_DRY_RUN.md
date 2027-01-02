# Accounts release checkpoint 5 — Cloudflare dry-run package (2027-01-02)

**Dry-run checkpoint (before deployment).** The subsequent isolated live deployment is documented in ACCOUNTS_RELEASE_STAGE_LIVE.md. Continues draft PR #49 at `390038cfad8dccec15cdff5c559e7f9c669e1125`.
No production or old preview resource, main, payment, VK, OAuth registration,
real credential, or real cloud save was changed.

## Package and guardrails

`node scripts/prepare-release-stage.mjs --out NEW_DIRECTORY` builds an isolated
static asset tree and two non-routable Wrangler configurations outside the
published game. It refuses to modify an existing output directory. Generated
configs are **dry-run only**: workers.dev and version preview URLs disabled,
no custom routes, no account ID, all provider and release flags disabled,
and an unmistakable dummy D1 UUID in the API config.

Reserved separate resource names:

- Static app: `star-catcher-release-preview`, canonical path `/star-catcher/`.
- API: `star-catcher-release-api`.
- Dedicated proposed D1: `star-catcher-release-preview-db` (not any existing
  game database), binding `RELEASE_DB`.

The asset root contains only the generated release game and allowlisted
browser modules, not server code, keys, or the test driver. Stage-specific
headers disable indexing/caching, embedding, referrer and MIME sniffing.
The actual origin/path contract is unchanged. Force the trailing slash for
the configured OAuth return URL. The API bundle imports the reviewed entry
and the existing pinned dependencies, rather than a second rewritten backend.

Review official Wrangler configuration, static assets and D1 instructions
before changing the dummy ID or flags:
- https://developers.cloudflare.com/workers/wrangler/configuration/
- https://developers.cloudflare.com/workers/static-assets/binding/
- https://developers.cloudflare.com/workers/static-assets/routing/advanced/html-handling/
- https://developers.cloudflare.com/workers/wrangler/commands/d1/
- https://developers.cloudflare.com/workers/wrangler/commands/workers/

## Verified

On DESKTOP-NI2B8MP, using the existing cached Wrangler 4.177.0 and local Node 24:
- 2/2 focused package tests passed (exact names, no routes/account ID,
  disabled flags/dummy UUID; existing-output protection).
- Static build: 16 files, Wrangler dry run exited successfully.
- API build: 64.00 KiB uncompressed, 17.04 KiB gzip, exactly the dedicated
  D1 binding and three false flags; Wrangler dry run exited successfully.
- Read-only authenticated D1 list succeeded; two existing databases, neither
  named the exact proposed stage D1. No D1 create, schema execute or deployed
  Worker update occurred.
- Output at `%TEMP%\star-catcher-stage-dryrun-20270102-10ddc77a` (contains no
  real account identifiers, credentials or user save data).
- Real dev/HTTPS asset serving, OAuth, newly provisioned D1, and actual phone
  still unverified in this release contour. Prior sync checkpoints retained.

Reproduce against a fresh output directory with the cached Wrangler if needed:
```sh
node --test src/cloud-save/tests/release-stage.test.mjs
node scripts/prepare-release-stage.mjs --out NEW_DIRECTORY
wrangler deploy --dry-run --config NEW_DIRECTORY/preview.wrangler.json --outdir NEW_DIRECTORY/preview-bundle
wrangler deploy --dry-run --config NEW_DIRECTORY/api.wrangler.json --outdir NEW_DIRECTORY/api-bundle
```

## Next gate: actual isolated deployment

Do not deploy the generated dry-run configs unchanged. First independently
confirm reserved Worker names do not already belong to another project or
deployment. Create only the exact proposed new D1, confirm fresh-empty
identity by name and UUID via the authenticated read-only list and schema
inspection, and apply `worker/release/schema.sql` only to that newly created
database. Check its marker and table names. If a candidate exists already,
stop for provenance review instead of overwriting/reapplying migration.
Generate separate local untracked reviewed deploy configs (real verified
new D1 UUID, exact two Worker names, workers.dev only, no alternate routes,
three flags initially false, version preview URLs disabled). Deploy only
those two new names, validate static canonical path, header policy and
disabled API behavior; then enable the general stage flag only and verify
provider discovery returns false/false.

Separate provider app registrations must explicitly match the new API
callback URLs and not reuse/change existing real OAuth registrations or
keys. Enable each independently after secure credential setup and consent;
never commit secret values. Verify actual Google/Yandex sign-in, D1 save
and restore with synthetic accounts, real Poco X6 Pro transfer and
rollback before proposing production. Keep VK, payments, levels and main
untouched.
