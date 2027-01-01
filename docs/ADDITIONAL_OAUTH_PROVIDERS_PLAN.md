# VK ID and Google — isolated integration plan

Status (2027-01-01): Google is enabled only in the isolated HTTPS sandbox; actual sign-in and empty-cloud read verified in [Google live checkpoint](GOOGLE_LIVE_PREVIEW_CHECKPOINT.md). VK ID remains mock-only and disabled. See [VK ID registration gate](VK_ID_REGISTRATION_GATE.md) and the historical [mock checkpoint](ADDITIONAL_OAUTH_MOCK_CHECKPOINT.md). The production game and main are unchanged.

## Shared architecture

Use the existing test-only HTTPS frontend and sandbox API. Keep Yandex's existing paths, issuer-derived identity keys, one-time browser-bound ticket exchange, 15-minute in-memory sessions, and save API versioning. The unique (provider, provider_subject) identity remains authoritative. Never automatically merge identities by matching email, name, or phone. For one profile with multiple providers, implement a distinct authenticated link flow. It must bind the new provider proof to the already authenticated user, consume a single-use link transaction, and reject identities already attached to another user. Linking, unlinking, and recovery need separate test cases.

Provider readiness must be fail-closed when the exact sandbox host, test binding, marker, explicit provider flag, required configuration or registered redirect is missing. No production credentials, client secrets in browser/URLs/source, refresh-token persistence, or payment privileges. Provider exchange must use pinned endpoints, request timeouts, minimal scopes, redacted errors, and strict callback validation. Keep provider access credentials only for the server-side identity lookup; never include them in the game session.

## Google (OpenID Connect)

Official guide: https://developers.google.com/identity/openid-connect/openid-connect
- Register a separate web testing client with a configured consent screen, client ID and encrypted Worker secret. Proposed redirect: https://star-catcher-sandbox-api.santacinema.workers.dev/auth/google/callback (validate exact registration before activation).
- Authorization code flow, random single-use state, nonce, S256 PKCE where supported. Request only openid; no offline consent or refresh credentials.
- Validate the ID token signature against Google's trusted JWKS, issuer, intended audience (and authorized party where relevant), expiry and nonce. Use verified sub; discard optional profile information. Use an audited JWT/OIDC library appropriate for Workers and pin the version. Reject untrusted keys/algorithms or unsupported metadata.
- Negative tests: wrong redirect/state/proof/nonce, replay, invalid signature, audience/issuer/expiry, provider denial, missing configuration, link conflict, separate synthetic identities.

## VK ID

Official SDK repository: https://github.com/VKCOM/vkid-web-sdk
Official web documentation to recheck: https://id.vk.ru/about/business/go/docs/ru/vkid/latest/vk-id/connection/start-integration/auth-without-sdk/auth-without-sdk-web
- The official SDK describes OAuth 2.1 and VK/Mail/Odnoklassniki sign-in options. Register an isolated web application and obtain its App ID; proposed callback https://star-catcher-sandbox-api.santacinema.workers.dev/auth/vk/callback.
- Verify current official callback, device_id, PKCE, state and token exchange requirements against the actual app configuration before implementing network requests. Prefer server-side exchange with validated provider identity. Do not send a guessed secret or add third-party scripts to the current hashed CSP without reviewing the documented requirements.
- Test supported Mail entry via VK only when enabled by the registered app. Reject missing/incorrect state or device ID, replay, mismatched verifier, malformed identity, and unconfigured provider routes.

## Activation gate

Required before real VK sign-in: a verified separate VK test registration, exact redirect settings, the app-specific integration instructions, and securely configured Worker variables/secrets where required. Google already passed its separate test activation gate; do not reuse Google or Yandex configuration for VK. Until the VK registration is verified, keep VK routes and controls absent/disabled. No keys are needed for mocked tests. Production main, production D1 and payment routes remain unchanged.
