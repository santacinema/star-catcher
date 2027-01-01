// Standalone prototype: do not wire into production until browser security review.
const API_ORIGIN = "https://star-catcher-api.santacinema.workers.dev";
export function createMemoryAuth({fetchImpl = globalThis.fetch, now = Date.now} = {}) {
  let token = null, expiry = 0, generation = 0;
  function clear() { token = null; expiry = 0; generation++; }
  function active() { if (token && now() >= expiry) clear(); return token !== null; }
  async function exchangeFromLocation(win = globalThis.window) {
    const url = new URL(win.location.href);
    const fragment = new URLSearchParams(url.hash.slice(1));
    const ticket = fragment.get("auth_ticket");
    if (!ticket) return false;
    url.hash = ""; // remove credential before the first network request
    win.history.replaceState(win.history.state, "", url.pathname + url.search);
    if (!/^[a-f0-9]{64}$/i.test(ticket)) throw new Error("Invalid login ticket");
    clear(); const current = generation;
    const response = await fetchImpl(API_ORIGIN + "/api/auth/exchange", {
      method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ticket}),
      cache:"no-store", credentials:"omit", redirect:"error"
    });
    if (!response.ok) throw new Error("Login exchange failed");
    const data = await response.json();
    if (generation !== current) throw new Error("Login superseded");
    if (data.tokenType !== "Bearer" || !/^[a-f0-9]{64}$/i.test(data.accessToken) ||
        !Number.isInteger(data.expiresAt) || data.expiresAt * 1000 <= now()) throw new Error("Invalid session response");
    token = data.accessToken; expiry = data.expiresAt * 1000; return true;
  }
  async function request(path, options = {}) {
    if (!/^\/api\/(?!auth\/exchange(?:$|[?#]))[a-z0-9/_-]+(?:\?[a-z0-9=&_-]*)?$/i.test(path)) throw new Error("Invalid API path");
    if (!active()) throw new Error("Login required");
    const current = generation, headers = new Headers(options.headers);
    headers.set("Authorization", "Bearer " + token);
    const response = await fetchImpl(API_ORIGIN + path, {...options, headers, cache:"no-store", credentials:"omit", redirect:"error"});
    if (response.status === 401 && current === generation) clear();
    return response;
  }
  async function logout() { const pending = active() ? request("/api/logout", {method:"POST"}) : null; clear(); if (pending) await pending; }
  return Object.freeze({exchangeFromLocation, request, logout, clear, active});
}
