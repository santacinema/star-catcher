// Test entry point only; intentionally no deployment configuration.
// It never reads env.DB and refuses to operate without an explicit test binding.
import {testProgressApi} from "./sandbox/test-progress-api.mjs";
import authWorker from "./worker-auth-no-domain-candidate.js";
import {createSandboxOrderApi} from "./payments/sandbox-order-api.mjs";
const ORIGIN = "https://santacinema.github.io";
const PREVIEW_ORIGIN = "https://star-catcher-preview.santacinema.workers.dev";
const SANDBOX_API_ORIGIN = "https://star-catcher-sandbox-api.santacinema.workers.dev";
const NAV_AUTH_ROUTES = new Set(["/auth/yandex/start","/auth/yandex/callback"]);
const EXCHANGE_ROUTE = "/api/auth/exchange";
const corsHeaders = origin => ({"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Methods":"GET, POST, PUT, OPTIONS",
  "Access-Control-Allow-Headers":"Authorization, Content-Type","Vary":"Origin","Cache-Control":"no-store"});
const SAFE_ROUTES = new Set(["/api/me","/api/save","/api/logout"]);
export default {
  async fetch(request,env) {
    // A single pinned origin. Enabling the separate preview removes the legacy
    // GitHub Pages origin rather than broadening CORS.
    const allowedOrigin=env.SANDBOX_PREVIEW_ENABLED==="true"?PREVIEW_ORIGIN:ORIGIN;
    const headers=corsHeaders(allowedOrigin);
    const json=(body,status=200)=>Response.json(body,{status,headers});
    const withCors=response=>{
      const out=new Headers(response.headers);
      for(const [key,value] of Object.entries(headers))out.set(key,value);
      return new Response(response.body,{status:response.status,headers:out});
    };
    if (env.SANDBOX_ENABLED !== "true" || !env.SANDBOX_DB) return json({error:"sandbox_disabled"},404);
    const db=env.SANDBOX_DB;
    const url=new URL(request.url),path=url.pathname,origin=request.headers.get("Origin");
    // Only the isolated public API may enable OAuth; no fallback to live credentials.
    const yandexReady=allowedOrigin===PREVIEW_ORIGIN&&url.origin===SANDBOX_API_ORIGIN&&
      env.SANDBOX_YANDEX_ENABLED==="true"&&typeof env.SANDBOX_YANDEX_CLIENT_ID==="string"&&
      !!env.SANDBOX_YANDEX_CLIENT_ID.trim()&&typeof env.SANDBOX_YANDEX_CLIENT_SECRET==="string"&&
      !!env.SANDBOX_YANDEX_CLIENT_SECRET.trim();
    const navAuth=NAV_AUTH_ROUTES.has(path);
    if (origin!==allowedOrigin && !(navAuth && origin===null)) return json({error:"origin_not_allowed"},403);
    if(path==="/api/auth/providers"&&allowedOrigin===PREVIEW_ORIGIN) {
      if(request.method!=="GET")return json({error:"method_not_allowed"},405);
      return json({yandex:yandexReady});
    }
    if(navAuth||path===EXCHANGE_ROUTE) {
      if(!yandexReady)return json({error:"not_found"},404);
      if(path===EXCHANGE_ROUTE&&request.method==="OPTIONS")return new Response(null,{status:204,headers});
      if(request.method!==(navAuth?"GET":"POST"))return json({error:"method_not_allowed"},405);
      const internalHeaders=new Headers(request.headers);
      if(origin!==null)internalHeaders.set("Origin",ORIGIN);
      const authEnv={DB:db,ISOLATED_YANDEX_PREVIEW:"true",APP_RETURN_URL:PREVIEW_ORIGIN+"/",
        YANDEX_REDIRECT_URI:SANDBOX_API_ORIGIN+"/auth/yandex/callback",
        YANDEX_CLIENT_ID:env.SANDBOX_YANDEX_CLIENT_ID,YANDEX_CLIENT_SECRET:env.SANDBOX_YANDEX_CLIENT_SECRET};
      return withCors(await authWorker.fetch(new Request(request,{headers:internalHeaders}),authEnv));
    }
    const orderRoute=path==="/sandbox/orders" || /^\/sandbox\/orders\/[A-Za-z0-9._:-]{1,128}$/.test(path);
    const progressRoute=path==="/sandbox/test-progress";
    if(progressRoute && (env.SANDBOX_TEST_PROGRESS_ENABLED!=="true" || allowedOrigin!==PREVIEW_ORIGIN || url.origin!==SANDBOX_API_ORIGIN))return json({error:"not_found"},404);
    const entitlementRoute=path==="/sandbox/entitlements";
    if (!SAFE_ROUTES.has(path) && !orderRoute && !entitlementRoute && !progressRoute) return json({error:"not_found"},404);
    if(request.method==="OPTIONS") return new Response(null,{status:204,headers});
    // Ordinary save/session routes never receive OAuth provider credentials.
    if(SAFE_ROUTES.has(path)) {
      // The shared auth candidate still validates its own fixed origin; only
      // after the sandbox check above normalize this INTERNAL request.
      const internalHeaders=new Headers(request.headers);
      internalHeaders.set("Origin",ORIGIN);
      return withCors(await authWorker.fetch(new Request(request,{headers:internalHeaders}),{DB:db}));
    }
    const authenticate=async req=>{
      const url=new URL(req.url);
      url.pathname="/api/me";
      url.search="";
      const response=await authWorker.fetch(new Request(url,{headers:{
        "Origin":ORIGIN,"Authorization":req.headers.get("Authorization") ?? ""
      }}),{DB:db});
      if(!response.ok) return null;
      const result=await response.json();
      return result.ok===true ? result.user?.id ?? null : null;
    };
    if(progressRoute) {
      try{return await testProgressApi(request,db,await authenticate(request),json);}catch{return json({error:"sandbox_test_progress_unavailable"},503);}
    }
    if(entitlementRoute) {
      if(request.method!=="GET") return json({error:"method_not_allowed"},405);
      try {
        const userId=await authenticate(request);
        if(!userId) return json({error:"unauthorized"},401);
        const {results}=await db.prepare("SELECT entitlement_id FROM player_entitlements WHERE user_id=? AND status='active' ORDER BY entitlement_id").bind(userId).all();
        return json({entitlements:results.map(row=>row.entitlement_id)});
      } catch {return json({error:"sandbox_error"},500);}
    }
    const response=await createSandboxOrderApi({enabled:true,db,authenticate})(request);
    return withCors(response);
  }
};
