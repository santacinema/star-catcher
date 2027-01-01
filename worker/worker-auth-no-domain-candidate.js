const APP_ORIGIN = "https://santacinema.github.io";
function configuredAppReturnUrl(env) {
  try {
    const target = new URL(env.APP_RETURN_URL);
    const preview = env.ISOLATED_YANDEX_PREVIEW === "true";
    const origin = preview ? "https://star-catcher-preview.santacinema.workers.dev" : APP_ORIGIN;
    const path = preview ? "/" : "/star-catcher/";
    if (target.protocol !== "https:" || target.origin !== origin ||
        target.pathname !== path || target.search || target.hash || target.username || target.password) return null;
    return target.toString();
  } catch { return null; }
}

function configuredYandexRedirectUri(request, env) {
  try {
    const target = new URL(env.YANDEX_REDIRECT_URI);
    const current = new URL(request.url);
    if (target.protocol !== "https:" || target.origin !== current.origin ||
        target.pathname !== "/auth/yandex/callback" || target.search || target.hash ||
        target.username || target.password) return null;
    return target.toString();
  } catch { return null; }
}
// Temporary no-domain access session; no refresh credential.
const SESSION_TTL_SECONDS = 15 * 60;
const LOGIN_TICKET_TTL_SECONDS = 90;
const OAUTH_STATE_TTL_SECONDS = 600;

function json(data, status = 200, origin = APP_ORIGIN) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Vary": "Origin",
      "Cache-Control": "no-store"
    }
  });
}

function redirect(url, headers = {}) {
  return new Response(null, {
    status: 302,
    headers: { Location: url, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", ...headers }
  });
}

function randomToken(bytes = 32) {
  const data = new Uint8Array(bytes);
  crypto.getRandomValues(data);
  return Array.from(data, b => b.toString(16).padStart(2, "0")).join("");
}

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

function getCookie(request, name) {
  const raw = request.headers.get("Cookie") || "";
  const entry = raw.split(";").map(v => v.trim()).find(v => v.startsWith(name + "="));
  if (!entry) return null;
  try {
    return decodeURIComponent(entry.slice(name.length + 1));
  } catch {
    return null;
  }
}

function cookie(name, value, maxAge, path = "/") {
  return `${name}=${encodeURIComponent(value)}; Path=${path}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

function stateCookieName(state) {
  return "sc_yandex_state_" + state.slice(0, 16);
}

function validStateFormat(state) {
  return typeof state === "string" && /^[a-f0-9]{64}$/i.test(state);
}

function appRedirectWithError(env, code, clearStateCookie) {
  const returnUrl = configuredAppReturnUrl(env);
  if (!returnUrl) return json({ error: "sandbox_redirect_not_configured" }, 503);
  const target = new URL(returnUrl);
  if (env.ISOLATED_YANDEX_PREVIEW === "true") target.hash = "login_error=" + encodeURIComponent(code);
  else target.searchParams.set("login_error", code);
  return redirect(target.toString(), { "Set-Cookie": clearStateCookie });
}

async function checkRateLimit(request, env, scope, limit, windowSeconds) {
  const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
  const keyHash = await sha256(scope + "\n" + clientIp);
  const now = Math.floor(Date.now() / 1000);
  const windowStart = Math.floor(now / windowSeconds) * windowSeconds;
  const row = await env.DB.prepare(
    `INSERT INTO auth_rate_limits (scope, key_hash, window_start, request_count)
     VALUES (?, ?, ?, 1)
     ON CONFLICT(scope, key_hash) DO UPDATE SET
       window_start = excluded.window_start,
       request_count = CASE
         WHEN auth_rate_limits.window_start = excluded.window_start
         THEN auth_rate_limits.request_count + 1
         ELSE 1
       END,
       updated_at = CURRENT_TIMESTAMP
     RETURNING request_count`
  ).bind(scope, keyHash, windowStart).first();

  if (!row || typeof row.request_count !== "number") {
    throw new Error("Rate limit storage unavailable");
  }
  if (row.request_count <= limit) return null;

  const retryAfter = Math.max(1, windowStart + windowSeconds - now);
  const response = json({ error: "Too many requests. Please try again later." }, 429);
  const headers = new Headers(response.headers);
  headers.set("Retry-After", String(retryAfter));
  return new Response(response.body, { status: 429, headers });
}

async function cleanupExpiredAuthData(env, now = Math.floor(Date.now() / 1000)) {
  const revokedRetention = now - 7 * 24 * 60 * 60;
  const staleRateLimitWindow = now - 24 * 60 * 60;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM oauth_states WHERE expires_at <= ?").bind(now),
    env.DB.prepare("DELETE FROM login_tickets WHERE expires_at <= ?").bind(now),
    env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ? OR revoked_at <= ?").bind(now, revokedRetention),
    env.DB.prepare("DELETE FROM auth_rate_limits WHERE window_start < ?").bind(staleRateLimitWindow)
  ]);
}

async function createOrFindUser(env, provider, subject, email) {
  const existing = await env.DB.prepare(
    "SELECT user_id FROM auth_identities WHERE provider = ? AND provider_subject = ?"
  ).bind(provider, subject).first();

  if (existing?.user_id) return existing.user_id;

  const userId = crypto.randomUUID();
  try {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO users (id) VALUES (?)").bind(userId),
      env.DB.prepare(
        "INSERT INTO auth_identities (id, user_id, provider, provider_subject, email) VALUES (?, ?, ?, ?, ?)"
      ).bind(crypto.randomUUID(), userId, provider, subject, email || null)
    ]);
    return userId;
  } catch (error) {
    // A concurrent callback may have created this provider identity. Never merge by email.
    const raced = await env.DB.prepare(
      "SELECT user_id FROM auth_identities WHERE provider = ? AND provider_subject = ?"
    ).bind(provider, subject).first();
    if (raced?.user_id) return raced.user_id;
    throw error;
  }
}

async function yandexStart(request, env) {
  const redirectUri = configuredYandexRedirectUri(request, env);
  if (!redirectUri || !configuredAppReturnUrl(env) || !env.YANDEX_CLIENT_ID || !env.YANDEX_CLIENT_SECRET) {
    return json({ error: "Yandex login is not configured" }, 503);
  }

  const preview=env.ISOLATED_YANDEX_PREVIEW==="true";
  const params=new URL(request.url).searchParams;
  const challengeValues=params.getAll("challenge");
  const choose=params.getAll("choose");
  if(preview&&choose.length&&(choose.length!==1||choose[0]!=="1"))return json({error:"Invalid account choice"},400);
  const challenge=challengeValues[0];
  if(preview&&(challengeValues.length!==1||!validStateFormat(challenge)))return json({error:"Invalid login challenge"},400);
  const state = randomToken(32);
  const stateHash = await sha256(state);
  const now = Math.floor(Date.now() / 1000);

  if(preview)await env.DB.prepare(
    "INSERT INTO oauth_states (state_hash, provider, nonce_hash, expires_at) VALUES (?, 'yandex', ?, ?)"
  ).bind(stateHash,challenge,now+OAUTH_STATE_TTL_SECONDS).run();
  else await env.DB.prepare(
    "INSERT INTO oauth_states (state_hash, provider, expires_at) VALUES (?, 'yandex', ?)"
  ).bind(stateHash, now + OAUTH_STATE_TTL_SECONDS).run();

  const authorize = new URL("https://oauth.yandex.ru/authorize");
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("client_id", env.YANDEX_CLIENT_ID);
  authorize.searchParams.set("redirect_uri", redirectUri);
  authorize.searchParams.set("state", state);
  if(preview&&choose[0]==="1")authorize.searchParams.set("force_confirm","yes");

  return redirect(authorize.toString(), {
    "Set-Cookie": cookie(stateCookieName(state), state, OAUTH_STATE_TTL_SECONDS, "/auth/yandex/callback")
  });
}

async function consumeYandexState(request, env, state) {
  if (!validStateFormat(state)) return false;
  const cookieState = getCookie(request, stateCookieName(state));
  if (!cookieState || state !== cookieState) return false;

  const stateHash = await sha256(state);
  const now = Math.floor(Date.now() / 1000);
  const preview=env.ISOLATED_YANDEX_PREVIEW==="true";
  const row = await env.DB.prepare(preview?
    "DELETE FROM oauth_states WHERE state_hash = ? AND provider = 'yandex' AND expires_at > ? RETURNING state_hash, nonce_hash":
    "DELETE FROM oauth_states WHERE state_hash = ? AND provider = 'yandex' AND expires_at > ? RETURNING state_hash"
  ).bind(stateHash, now).first();
  return preview?(row?.state_hash&&validStateFormat(row.nonce_hash)?row.nonce_hash:false):Boolean(row?.state_hash);
}

async function yandexCallback(request, env) {
  const url = new URL(request.url);
  const redirectUri = configuredYandexRedirectUri(request, env);
  if (!redirectUri || !configuredAppReturnUrl(env)) return json({ error: "sandbox_redirect_not_configured" }, 503);
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  const stateCookie = validStateFormat(state) ? stateCookieName(state) : "sc_yandex_state_invalid";
  const clearStateCookie = cookie(stateCookie, "", 0, "/auth/yandex/callback");

  // Consume the state even when the provider denies consent; it must never be reusable.
  const validState = await consumeYandexState(request, env, state);
  if (!validState) return appRedirectWithError(env, "invalid_or_expired_state", clearStateCookie);
  if (url.searchParams.has("error")) return appRedirectWithError(env, "provider_denied", clearStateCookie);
  if (!code || code.length > 4096) return appRedirectWithError(env, "missing_code", clearStateCookie);

  const tokenBody = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    client_id: env.YANDEX_CLIENT_ID || "",
    client_secret: env.YANDEX_CLIENT_SECRET || "",
    redirect_uri: redirectUri
  });

  let tokenResponse;
  try {
    tokenResponse = await fetch("https://oauth.yandex.ru/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: tokenBody,
      signal: AbortSignal.timeout(8000)
    });
  } catch {
    return appRedirectWithError(env, "token_exchange_unavailable", clearStateCookie);
  }
  if (!tokenResponse.ok) return appRedirectWithError(env, "token_exchange_failed", clearStateCookie);

  let tokenData;
  try {
    tokenData = await tokenResponse.json();
  } catch {
    return appRedirectWithError(env, "token_exchange_invalid_response", clearStateCookie);
  }
  if (typeof tokenData.access_token !== "string" || !tokenData.access_token) {
    return appRedirectWithError(env, "missing_access_token", clearStateCookie);
  }

  let profileResponse;
  try {
    profileResponse = await fetch("https://login.yandex.ru/info?format=json", {
      headers: { Authorization: "OAuth " + tokenData.access_token },
      signal: AbortSignal.timeout(8000)
    });
  } catch {
    return appRedirectWithError(env, "profile_lookup_unavailable", clearStateCookie);
  }
  if (!profileResponse.ok) return appRedirectWithError(env, "profile_lookup_failed", clearStateCookie);

  let profile;
  try {
    profile = await profileResponse.json();
  } catch {
    return appRedirectWithError(env, "profile_lookup_invalid_response", clearStateCookie);
  }
  if (profile.id === undefined || profile.id === null || String(profile.id).length === 0 || String(profile.id).length > 256) {
    return appRedirectWithError(env, "invalid_profile", clearStateCookie);
  }

  const email = env.ISOLATED_YANDEX_PREVIEW === "true" ? null : (profile.default_email ||
    (Array.isArray(profile.emails) ? profile.emails[0] : null));
  const userId = await createOrFindUser(env, "yandex", String(profile.id), email);

  const ticket = randomToken(32);
  const ticketHash = await sha256(env.ISOLATED_YANDEX_PREVIEW==="true"?ticket+":"+validState:ticket);
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare(
    "INSERT INTO login_tickets (ticket_hash, user_id, expires_at) VALUES (?, ?, ?)"
  ).bind(ticketHash, userId, now + LOGIN_TICKET_TTL_SECONDS).run();

  const target = new URL(configuredAppReturnUrl(env));
  target.hash = "auth_ticket=" + encodeURIComponent(ticket);
  return redirect(target.toString(), { "Set-Cookie": clearStateCookie });
}

async function readJsonBodyLimited(request, maxBytes) {
  const lengthHeader = request.headers.get("Content-Length");
  if (lengthHeader !== null) {
    if (!/^(0|[1-9][0-9]*)$/.test(lengthHeader)) {
      return { ok: false, status: 400, error: "Invalid Content-Length" };
    }
    if (Number(lengthHeader) > maxBytes) {
      return { ok: false, status: 413, error: "Request too large" };
    }
  }

  if (!request.body) return { ok: false, status: 400, error: "Invalid JSON" };

  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) {
        await reader.cancel("Invalid request body");
        return { ok: false, status: 400, error: "Invalid JSON" };
      }
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel("Request body too large"); } catch {}
        return { ok: false, status: 413, error: "Request too large" };
      }
      chunks.push(value);
    }
  } catch {
    try { await reader.cancel(); } catch {}
    return { ok: false, status: 400, error: "Invalid JSON" };
  } finally {
    try { reader.releaseLock(); } catch {}
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON" };
  }
}

async function exchangeLoginTicket(request, env) {
  const parsed = await readJsonBodyLimited(request, 2048);
  if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
  const body = parsed.value;
  if (typeof body?.ticket !== "string" ||
      body.ticket.length !== 64 ||
      !/^[a-f0-9]+$/i.test(body.ticket)) {
    return json({ error: "Invalid ticket" }, 400);
  }

  const preview=env.ISOLATED_YANDEX_PREVIEW==="true";
  if(preview&&(!validStateFormat(body.verifier)||Object.keys(body).some(k=>k!=="ticket"&&k!=="verifier")))return json({error:"Invalid login verifier"},400);
  const ticketHash = await sha256(preview?body.ticket+":"+await sha256(body.verifier):body.ticket);
  const now = Math.floor(Date.now() / 1000);
  const ticketRow = await env.DB.prepare(
    "DELETE FROM login_tickets WHERE ticket_hash = ? AND expires_at > ? RETURNING user_id"
  ).bind(ticketHash, now).first();

  if (!ticketRow?.user_id) return json({ error: "Ticket expired or already used" }, 401);

  const sessionToken = randomToken(32);
  const sessionHash = await sha256(sessionToken);
  await env.DB.prepare(
    "INSERT INTO sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)"
  ).bind(crypto.randomUUID(), ticketRow.user_id, sessionHash, now + SESSION_TTL_SECONDS).run();

  return json({ ok: true, accessToken: sessionToken, tokenType: "Bearer", expiresAt: now + SESSION_TTL_SECONDS });
}

function bearerToken(request) {
  const auth = request.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const token = auth.slice(7);
  if (token.length !== 64 || !/^[a-f0-9]+$/i.test(token)) return null;
  return token;
}

async function authenticatedSession(request, env) {
  const token = bearerToken(request);
  if (!token) return null;
  const tokenHash = await sha256(token);
  const now = Math.floor(Date.now() / 1000);
  return await env.DB.prepare(
    "SELECT users.id FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ? AND sessions.expires_at > ? AND sessions.revoked_at IS NULL"
  ).bind(tokenHash, now).first();
}

function validateSaveValue(value, depth = 0, budget = { nodes: 0 }) {
  if (++budget.nodes > 12000 || depth > 12) return false;
  if (value === null || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER;
  if (typeof value === "string") return value.length <= 4096;
  if (Array.isArray(value)) {
    if (value.length > 2000) return false;
    return value.every(item => validateSaveValue(item, depth + 1, budget));
  }
  if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return false;
  const entries = Object.entries(value);
  if (entries.length > 256) return false;
  for (const [key, child] of entries) {
    if (!key || key.length > 80 || key === "__proto__" || key === "prototype" || key === "constructor") return false;
    if (!validateSaveValue(child, depth + 1, budget)) return false;
  }
  return true;
}

function validateCloudSaveV1(save) {
  // Until a server-authoritative economy/entitlement ledger exists, cloud v1
  // deliberately accepts only non-economic state. Client wallets, purchases,
  // owned skins, upgrades, and reward counters are not trusted inputs.
  const exactKeys = (value, allowed) => value && typeof value === "object" &&
    !Array.isArray(value) && Object.keys(value).every(key => allowed.includes(key));
  if (!exactKeys(save, ["schemaVersion", "progress", "settings", "statistics"]) ||
      save.schemaVersion !== 1) return false;
  if (!exactKeys(save.progress, ["galaxy"]) ||
      !exactKeys(save.progress.galaxy, ["completed", "selectedWorldId"])) return false;
  const galaxy = save.progress.galaxy;
  const worlds = ["first-flight", "amethyst-depth", "fire-frontier", "ice-abyss", "universe-heart", "comet-belt"];
  if (!Number.isSafeInteger(galaxy.completed) || galaxy.completed < 0 || galaxy.completed > 8 ||
      !(galaxy.selectedWorldId === null || worlds.includes(galaxy.selectedWorldId))) return false;
  if (!exactKeys(save.settings, ["graphicsQuality"]) ||
      !["auto", "high", "balanced", "low"].includes(save.settings.graphicsQuality)) return false;
  if (!exactKeys(save.statistics, ["bestScore"]) ||
      !Number.isSafeInteger(save.statistics.bestScore) || save.statistics.bestScore < 0) return false;
  return true;
}

async function getCloudSave(request, env) {
  if (request.headers.get("Origin") !== APP_ORIGIN) return json({ error: "Origin not allowed" }, 403);
  const limited = await checkRateLimit(request, env, "cloud_save_read", 120, 600);
  if (limited) return limited;
  const user = await authenticatedSession(request, env);
  if (!user?.id) return json({ error: "Unauthorized" }, 401);
  const row = await env.DB.prepare(
    "SELECT save_json, version, updated_at FROM player_saves WHERE user_id = ?"
  ).bind(user.id).first();
  if (!row) return json({ ok: true, save: null, version: 0, updatedAt: null });
  let save;
  try { save = JSON.parse(row.save_json); } catch { return json({ error: "Stored save is invalid" }, 500); }
  return json({ ok: true, save, version: row.version, updatedAt: row.updated_at });
}

async function putCloudSave(request, env) {
  if (request.headers.get("Origin") !== APP_ORIGIN) return json({ error: "Origin not allowed" }, 403);
  const limited = await checkRateLimit(request, env, "cloud_save_write", 60, 600);
  if (limited) return limited;
  const user = await authenticatedSession(request, env);
  if (!user?.id) return json({ error: "Unauthorized" }, 401);
  const parsed = await readJsonBodyLimited(request, 65536);
  if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
  const body = parsed.value;
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some(key => !["schemaVersion", "baseVersion", "clientSaveId", "save"].includes(key)) ||
      body.schemaVersion !== 1 ||
      !Number.isSafeInteger(body.baseVersion) || body.baseVersion < 0 ||
      typeof body.clientSaveId !== "string" || !/^[A-Za-z0-9._:-]{1,64}$/.test(body.clientSaveId) ||
      !body.save || typeof body.save !== "object" || Array.isArray(body.save) ||
      !validateSaveValue(body.save) || !validateCloudSaveV1(body.save)) {
    return json({ error: "Invalid save envelope" }, 400);
  }
  const serialized = JSON.stringify(body.save);
  if (new TextEncoder().encode(serialized).byteLength > 60000) {
    return json({ error: "Save payload too large" }, 413);
  }
  // Initial creation and versioned updates are distinct atomic operations.
  // A stale nonzero version must not recreate a missing save.
  const row = body.baseVersion === 0
    ? await env.DB.prepare(
        `INSERT INTO player_saves (user_id, save_json, version)
         VALUES (?, ?, 1)
         ON CONFLICT(user_id) DO NOTHING
         RETURNING version, updated_at`
      ).bind(user.id, serialized).first()
    : await env.DB.prepare(
        `UPDATE player_saves SET save_json = ?, version = version + 1,
           updated_at = CURRENT_TIMESTAMP
         WHERE user_id = ? AND version = ?
         RETURNING version, updated_at`
      ).bind(serialized, user.id, body.baseVersion).first();
  if (!row) {
    const current = await env.DB.prepare(
      "SELECT version, updated_at FROM player_saves WHERE user_id = ?"
    ).bind(user.id).first();
    return json({ error: "Save version conflict", code: "SAVE_VERSION_CONFLICT", version: current?.version ?? 0, updatedAt: current?.updated_at ?? null }, 409);
  }
  return json({ ok: true, version: row.version, updatedAt: row.updated_at, clientSaveId: body.clientSaveId });
}

async function getCurrentUser(request, env) {
  const token = bearerToken(request);
  if (!token) return json({ error: "Unauthorized" }, 401);

  const tokenHash = await sha256(token);
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(
    "SELECT users.id, users.created_at FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ? AND sessions.expires_at > ? AND sessions.revoked_at IS NULL"
  ).bind(tokenHash, now).first();

  if (!row) return json({ error: "Unauthorized" }, 401);
  return json({ ok: true, user: { id: row.id, createdAt: row.created_at } });
}

async function logout(request, env) {
  const token = bearerToken(request);
  if (!token) return json({ ok: true });

  const tokenHash = await sha256(token);
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare(
    "UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL"
  ).bind(now, tokenHash).run();
  return json({ ok: true });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");

    if (origin && origin !== APP_ORIGIN) {
      return json({ error: "Origin not allowed" }, 403);
    }

    if (request.method === "OPTIONS") {
      if (origin !== APP_ORIGIN) return new Response(null, { status: 403 });
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": APP_ORIGIN,
          "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Authorization",
          "Access-Control-Max-Age": "86400",
          "Vary": "Origin"
        }
      });
    }

    try {
      if (request.method === "GET" && url.pathname === "/") {
        return json({ service: "star-catcher-api", status: "running" });
      }

      if (request.method === "GET" && url.pathname === "/api/health") {
        const result = await env.DB.prepare("SELECT 1 AS database_connected").first();
        if (result?.database_connected !== 1) throw new Error("Database unavailable");
        return json({
          status: "ok",
          service: "star-catcher-api",
          database: "connected",
          providers: {
            yandex: Boolean(env.YANDEX_CLIENT_ID && env.YANDEX_CLIENT_SECRET),
            google: false,
            vk: false
          }
        });
      }

      if (request.method === "GET" && url.pathname === "/auth/yandex/start") {
        const limited = await checkRateLimit(request, env, "yandex_start", 10, 600);
        if (limited) return limited;
        return await yandexStart(request, env);
      }
      if (request.method === "GET" && url.pathname === "/auth/yandex/callback") {
        const limited = await checkRateLimit(request, env, "yandex_callback", 20, 600);
        if (limited) return limited;
        const stateValues = url.searchParams.getAll("state");
        const codeValues = url.searchParams.getAll("code");
        if (stateValues.length !== 1 || codeValues.length > 1) {
          return appRedirectWithError(env, "malformed_callback", cookie("sc_yandex_state_invalid", "", 0, "/auth/yandex/callback"));
        }
        return await yandexCallback(request, env);
      }
      if (request.method === "POST" && url.pathname === "/api/auth/exchange") {
        if (origin !== APP_ORIGIN) return json({ error: "Origin not allowed" }, 403);
        const limited = await checkRateLimit(request, env, "ticket_exchange", 30, 600);
        if (limited) return limited;
        return await exchangeLoginTicket(request, env);
      }
      if (request.method === "GET" && url.pathname === "/api/save") return await getCloudSave(request, env);
      if (request.method === "PUT" && url.pathname === "/api/save") return await putCloudSave(request, env);
      if (request.method === "GET" && url.pathname === "/api/me") {
        return await getCurrentUser(request, env);
      }
      if (request.method === "POST" && url.pathname === "/api/logout") {
        if (origin !== APP_ORIGIN) return json({ error: "Origin not allowed" }, 403);
        return await logout(request, env);
      }
      return json({ error: "Not found" }, 404);
    } catch {
      // Do not leak provider responses, SQL details, credentials, or raw tokens to clients.
      return json({ error: "Internal server error" }, 500);
    }
  },
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(cleanupExpiredAuthData(env));
  }
};

