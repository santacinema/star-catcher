# VK ID registration gate — 2027-01-01

Baseline: `1fbd7df76b3a8e42515831398049be662e36e168`, isolated branch
`feature/universal-accounts-foundation`, draft PR #48. Google and Yandex are
active in the sandbox; VK and account linking are not active. The historic mock
adapter remains unimported by the currently deployed Worker.

## Evidence available today

Official VK web SDK repository: https://github.com/VKCOM/vkid-web-sdk (SDK
reference version 2.6.1 at https://vkcom.github.io/vkid-web-sdk/docs/index.html).
It documents OAuth 2.1, APP_ID from a registered application, code exchange with
device ID and PKCE verifier, and an authorized user-info lookup. VK, Mail and
Odnoklassniki options are described by the SDK, but require confirmation in the
actual registered app. The SDK's `AuthResponse` includes a code, state, device
ID, code lifetime, and a response kind of `code_v2`. `TokenResult` documents a
numeric user ID, state, access token, token type and lifetime; `UserInfoResult`
is a partial user record. These are SDK contracts, not proof of the direct
server-side flow, wire format, or enabled scopes for our unregistered app.

- Auth reference: https://vkcom.github.io/vkid-web-sdk/docs/classes/auth.Auth.html
- Callback type: https://vkcom.github.io/vkid-web-sdk/docs/interfaces/auth.AuthResponse.html
- Token type: https://vkcom.github.io/vkid-web-sdk/docs/interfaces/auth.TokenResult.html
- User-info type: https://vkcom.github.io/vkid-web-sdk/docs/interfaces/auth.UserInfoResult.html
- SDK tests: https://github.com/VKCOM/vkid-web-sdk/blob/master/__tests__/auth/auth.tests.ts
- Official create-app guide (linked by the SDK README):
  https://id.vk.ru/about/business/go/docs/ru/vkid/latest/vk-id/connection/create-application
- Direct web integration guide (not accessible during this check):
  https://id.vk.ru/about/business/go/docs/ru/vkid/latest/vk-id/connection/start-integration/auth-without-sdk/auth-without-sdk-web

Do not infer missing direct-flow requirements from the SDK tests, substitute an
unofficial endpoint, or grant optional email/phone permissions just to obtain
an account identity. No external VK network call, SDK package, secret, OAuth
configuration, or browser script was added by this checkpoint.

## Owner's registration step

Open the VK ID create-app guide in the owner's browser and inspect the existing
application list first. Reuse an existing **test-only** app if it matches these
requirements; otherwise register a separate Web application. Proposed name:
`Ловец звёзд — тест`. Do not modify the existing production app. Use these exact
values only where the app's documented matching rules permit them:

| Setting | Proposal / evidence required |
|---|---|
| Platform | Web |
| Site URL | `https://star-catcher-preview.santacinema.workers.dev/` |
| Website origin / host | `https://star-catcher-preview.santacinema.workers.dev` / `star-catcher-preview.santacinema.workers.dev` |
| Proposed exact redirect URI | `https://star-catcher-sandbox-api.santacinema.workers.dev/auth/vk/callback` |
| APP_ID | Numeric ID shown by the actual registered test application |
| Identity methods | VK ID first; Mail/OK only if supported and enabled |
| Allowed test users | Confirm the test app's real test mode, restrictions and ownership |

The preview and callback have different hosts. Confirm the portal allows this
combination. If it requires a different domain configuration or a same-origin
callback, stop and capture the constraint; do not register an unrelated or
wildcard URL, use the public GitHub Pages origin, or change the working Worker.

Before implementation, record the app-specific official instructions: flow
(SDK vs direct), callback response mode and all required parameters, approved
redirect, authorization/token/user-info endpoints and methods, PKCE S256,
device/state semantics, client authentication (including whether a secret is
required), permitted minimal scopes, immutable verified profile ID mapping and
error/expiry behaviors. Keep all app secrets out of screenshots, chat, source,
logs and frontend; if one is actually required, configure it separately as an
encrypted sandbox Worker binding. App ID alone does not grant authorization.

## Verified fail-closed gate, no rollout

`node --test worker/tests/vk-rollout-gate.test.mjs`: 1 focused test passed.
The current Google wrapper with real sandbox routing and marker-only D1 double
still returns only Yandex+Google discovery, rejects VK start/callback/exchange
and linking even if guessed VK/mock flags are supplied, rejects foreign origins,
and never reads or writes account data in those rejected requests.
Live sandbox read-only probe: providers `{"yandex":true,"google":true}`;
VK start and exchange preflight both HTTP 404. No active versions changed.

Next step requires the owner's VK application settings/official integration
instructions. Existing mock tests already cover identity matching, PKCE/state,
replay, isolated users and explicit linking; do not repeat them without an
implementation change. No account is automatically merged by email.
 
## Registered test app checkpoint — 2027-01-01

Owner completed the VK registration wizard in Yandex Browser. The success
screen explicitly reported that the separate Web application was created,
with visible name «Ловец звёзд тест». The subsequent VK Business ID profile
displayed both the self-employed status and «Профиль подтверждён».
No personal identifiers, tax numbers, documents or credentials are recorded.

After registration and profile confirmation, a read-only comparison in the
actual test application's settings in Yandex Browser confirmed both persisted
values exactly: the base domain and trusted redirect URL match the proposals
above. The application ID and key sections are visible; no keys or identifier
values were collected or recorded. This confirms acceptance of the different
preview/API hosts by the registration UI, not acceptance by a live OAuth
flow. Test-user restrictions, supported identity methods, official app-specific
direct integration contract and any required client authentication still
need independent confirmation in the app settings. No live VK OAuth call,
secret configuration, code change or deployment was performed. The
fail-closed VK routing gate remains in effect; Google and Yandex sandbox
behavior was not re-tested. Do not treat registration as an OAuth test.
 
## Official direct Web REST contract and confidential-mode gate — 2027-01-01

Reviewed the actual official VK ID documentation pages opened by the owner
in Yandex Browser: «Справочник методов API VK ID», «Как работает авторизация
VK ID на Web» and «Этап 1. Создание и настройка приложения» (section
«Типы приложения»). This supersedes the earlier lack of direct-flow docs.

- Authorization endpoint GET https://id.vk.ru/authorize uses response_type=code,
  client_id, exact redirect_uri, state, code_challenge and S256 method;
  callback includes code, state and device_id in the URL query. Code TTL is
  ten minutes; our own shorter transaction lifetime remains valid.
- POST https://id.vk.ru/oauth2/auth with form-encoded authorization_code,
  code_verifier, redirect_uri, code, client_id, device_id and state. VK returns
  access_token, refresh_token, id_token, token_type, expires_in, user_id,
  state and scope. No token is written to client storage or logs.
- POST https://id.vk.ru/oauth2/user_info uses form-encoded client_id and
  access_token, returning user.user_id. Require agreement with verified
  token exchange user_id and never merge by email. Default minimal access
  is vkid.personal_info. Do not request email or phone. No refresh flow needed.
- The official Web flow distinguishes public (frontend token exchange) and
  confidential (backend exchange) applications. For confidential apps the
  docs instruct browser-generated PKCE, sending verifier to backend only
  during code exchange, retaining provider tokens on the backend, setting
  app confidentiality, allowlisting the backend egress IP address(es), and
  including service_token in authorization code/refresh exchange.
- Our existing Cloudflare Workers sandbox has no verified dedicated stable
  egress IP. Cloudflare's dedicated CDN egress IP documentation identifies
  an Enterprise feature and describes conditional Worker fetch behavior:
  https://developers.cloudflare.com/smart-shield/configuration/dedicated-egress-ips/
  https://developers.cloudflare.com/smart-shield/configuration/dedicated-egress-ips/other-products/
  Do not assume the standard workers.dev host IP, a residential address,
  a sampled runtime egress address, or all Cloudflare IPs satisfy this gate.
  Do not purchase or change plans, add a broad allowlist, or weaken OAuth.

Decision: keep VK disabled until a documented, verified egress solution
or separately reviewed VK-supported public-flow design is available.
No confidentiality setting was changed; no key requested, stored or deployed.
Existing synthetic mock and Google/Yandex behavior are unchanged. Public
frontend token exchange is not an automatic substitute for the existing
server-side security architecture. Record exact app mode and test access
constraints before any live VK rollout.
 
## Confidential REST transport fixture checkpoint

Cloudflare Workers VPC beta is available on free Workers plans, but dedicated
Gateway egress IPs still require a Zero Trust Enterprise add-on, according to:
https://developers.cloudflare.com/workers-vpc/configuration/vpc-networks/
https://developers.cloudflare.com/cloudflare-one/traffic-controls/egress-policies/dedicated-egress-ips/
This is not a verified no-cost solution for the confidential VK allowlist.
No plan, network settings or billing were changed. A public browser-token
flow needs independent documented app/audience binding and replay protection
before any backend session is issued; do not accept client-supplied user IDs
or decode an unverified JWT. No such proof was established.

Added an unimported, synthetic-only confidential REST transport fixture
(worker/sandbox/vk-rest-contract-candidate.mjs) using the existing mock
identity validator. A fetch fixture is mandatory; no global fetch, credentials,
live routes or deployment. The exact form-encoded token request includes
service_token; the user-info request does not. Fixed test redirect and
official endpoints, redirect rejection, bounded JSON, minimal scope,
canonical subject equality, and generic errors are exercised. Only the
verified synthetic subject is returned, never any token or user data.

On DESKTOP-NI2B8MP, Node v24.22.1, the 22 focused tests in
worker/tests/vk-rest-contract-candidate.test.mjs passed, with no network
to VK, using the existing dependency from the exact previous branch head.
Previously confirmed regressions were not rerun without relevant changes.
A real public-flow proof or stable egress remains the activation gate.
 
## Conditional no-cost egress design — 2027-01-02

A possible separate confidential-exchange relay uses a small Oracle Cloud
Always Free VM with a reserved public IPv4 plus Cloudflare Workers VPC
Services (beta) over a private Cloudflare Tunnel. The request to VK would
egress from the VM, not the shared Worker gateway. This is distinct from
Cloudflare dedicated egress IP and does not inherently require a custom
public domain or a public relay endpoint.

First-party evidence:
- OCI Always Free compute and its capacity/idle-reclamation constraints:
  https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm
- OCI reserved public IPv4 persists beyond the VM lifecycle:
  https://docs.oracle.com/en-us/iaas/Content/Network/Tasks/managingpublicIPs.htm
- Historical OCI reservation release says no charge for the feature; confirm
  current pricing/Always Free eligibility for this account before allocation:
  https://blogs.oracle.com/cloud-infrastructure/release-announcement-reserved-public-ips-are-now-available-on-oracle-cloud-infrastructure
- OCI signup requires eligible, accurate owner details and may require a card
  verification hold; no paid upgrade; availability varies by region/account:
  https://www.oracle.com/cloud/free/faq/
- Worker VPC Services beta supports a specifically bound private origin
  via Cloudflare Tunnel on Free and Paid plans (directory permissions needed):
  https://developers.cloudflare.com/workers-vpc/configuration/vpc-services/
  https://developers.cloudflare.com/workers-vpc/configuration/tunnel/

Proposed topology: isolated preview Worker retains browser-bound OAuth
transaction, local game account mapping and D1. A private VPC Service binds
only to the relay service/port. The relay authenticates requests from the
sandbox Worker, enforces short-lived one-use signed requests, fixed app ID,
redirect URI, fixed provider hosts/paths and bounded bodies/timeouts. It
holds the separate test service token securely, performs VK confidential
exchange and user_info verification, discards provider/refresh tokens and
returns only a verified subject. No generic proxy, arbitrary URL fetching,
public ingress, home-PC network exposure, shared CIDR or actual player
progress. Do not equate VPC connectivity with authentication.

Before implementation/deployment: owner confirms an eligible Oracle account
and agrees to any required card verification; verify current $0 resource
eligibility, reserved-IP availability and account-specific limits without
upgrading. Verify actual reserved VM IPv4 and egress match, restricted TLS
connectivity to VK, private service access and rejection of unauthenticated
or replayed requests on an isolated test relay. Only then consider entering
that exact IP in test-only VK confidential settings and secure secret
configuration. Idle reclamation and beta changes must fail closed; this
is a candidate for testing, not guaranteed reliable production hosting.

No Oracle account, resource, IP, tunnel, VPC binding, credential, OAuth flag,
billing setting, subscription or deployment has been created or changed.
The 22 fixture tests from efa746b remain the last relevant test run; no
duplicate test run for this documentation-only decision. Await required
owner participation only at account eligibility/verification; if not
available, keep VK disabled and ask VK support about a documented
public-flow app-bound identity proof rather than relax authentication.
