# Security audit: CSP, external scripts, and browser persistence

Date: 2026-12-29  
Scope: `feature/universal-accounts-foundation` only. Read-only audit of the current game entry point and its two local data scripts.

## Findings

### Content Security Policy

- `index.html` has no Content-Security-Policy meta policy.
- No repository-level `_headers`, `netlify.toml`, `vercel.json`, or checked-in Pages workflow configuration was found at the expected paths in this branch.
- The entry point contains one large inline JavaScript block (about 130 KB), one inline `<style>` block, and 10 inline `style=` attributes.
- It uses event listeners rather than inline `on...` event attributes; no inline event-handler attributes were found.
- No `eval()` or `new Function()` use was found in the entry point.

**Recommendation:** do not add a strict CSP blindly. First move the inline JavaScript and CSS into same-origin files, remove inline style attributes where practical, and test the game. Then deploy an HTTP-header CSP (preferred) with a report-only phase before enforcement. A meta policy alone cannot provide every CSP directive and does not replace response headers.

### External script supply chain

The only external script tags are same-origin relative files:

- `world-catalog.js` — data-only campaign catalog; no network APIs, storage APIs, DOM HTML sinks, or dynamic code execution found.
- `progression.js` — local progression calculation; no network APIs, storage APIs, DOM HTML sinks, or dynamic code execution found.

No remote script URLs, dynamic script-element creation, module imports, or runtime `eval` patterns were found in the audited files.

### Browser persistence

The game uses `localStorage` for ordinary, non-authentication game state. Observed keys:

- `star-catcher-graphics-v1`
- `star-catcher-achievements-v1`
- `star-catcher-best`
- `star-catcher-galaxy-v1`
- `star-catcher-ship-upgrades-v1`
- `star-catcher-crystals-v1`
- `star-catcher-crystals-migrated-v1`
- `star-catcher-store-v1`
- `star-catcher-store-runs-v1`
- `star-catcher-credits-v1`
- `star-catcher-shop-v1`

The audited game code does not use `sessionStorage`, IndexedDB, or cookies. The above keys represent local game progress/settings and must be preserved during any future cloud-save migration.

**Authentication boundary:** do not store access tokens, refresh tokens, OAuth codes, or session secrets in any of these keys, in `localStorage`, or in `sessionStorage`. The agreed auth design keeps the short-lived access token in memory only. Game progress persistence and authentication token persistence are separate concerns.

## Limitations and next safe steps

- This was a static source audit, not a browser penetration test or a live CSP report-only test.
- No production headers, Worker, default branch, or deployed site were changed.
- Before enforcing CSP: extract inline JS/CSS into same-origin assets, verify all runtime resource origins (including any future audio/image/network features), add a report-only policy at the hosting layer if supported, test menu/game/shop/audio and mobile flows, then tighten directives based on reports.
- Keep existing local game saves intact while designing any cloud-save synchronization. Do not clear or rename the listed keys as part of authentication work.


## Follow-up: inline asset extraction completed

On 2026-12-29, the game entry point was refactored on this feature branch:

- Moved the complete inline stylesheet into `styles.css`.
- Moved the complete inline game script into `game.js`.
- Updated `index.html` to load the stylesheet and scripts from same-origin relative paths.
- Preserved script order: `world-catalog.js`, `progression.js`, then `game.js`.
- Follow-up source inspection confirms zero inline `<style>` blocks, zero inline `<script>` blocks, zero static `style=` attributes, and zero inline `on...` event-handler attributes in `index.html`.
- The same 11 ordinary game-progress `localStorage` keys remain present in `game.js`; they were not migrated, renamed, or cleared.
- No CSP has been enabled yet. Next step is to verify JavaScript syntax and browser gameplay on desktop/mobile, then introduce a hosting-level CSP in report-only mode and inspect violations before enforcement.

The refactor was committed only to `feature/universal-accounts-foundation`. This was a source-level verification; a live browser regression test has not yet been performed.
