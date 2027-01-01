# Temporary no-domain session prototype

Branch-only; not deployed. Candidate uses 15-minute opaque bearer access sessions, no refresh endpoint. Exchange returns accessToken, tokenType and expiresAt; hashes remain in D1. Prototype client keeps token in a closure, strips login fragment before exchange, sends credentials: omit and no-store, clears on expiry/401/logout. Reload requires login again. Multiple tabs are independent. Server expiry is authoritative; client clock may be wrong. Local logout clears even if server revocation fails; token remains usable until server expiry if revocation fails.

## Security limitations and gates
- XSS can steal or use an active bearer token. Existing inline scripts and innerHTML require audit; no production wiring in this commit.
- Review CSP compatibility with inline game code; move scripts or use reviewed hashes, restrict connect-src, object-src and base-uri. Avoid unsafe HTML interpolation and third-party scripts. Do not treat CSP alone as sufficient.
- Ticket exchange is single-use in baseline; response loss requires re-login. Verify callback fragment key and redirects in a real browser before integration.
- Existing D1 rate-limit migration must be staged before candidate can run; do not apply to production without approval.
- Test real Yandex OAuth, mobile browsers, reload, logout, expiry and simultaneous tabs on isolated staging. Existing 30-day sessions would need a separate migration/revocation decision; do not invalidate production sessions blindly.
- Account linking, Google, VK and cloud saves remain out of scope.
- Suggested commands: node --check worker/worker-auth-no-domain-candidate.js; node --test worker/tests/no-domain-client.test.mjs. Existing server tests must be adapted to new response contract before deployment.
