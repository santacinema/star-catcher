// Future full sandbox deployment entry. No production config / OAuth endpoints.
import sandbox from '../sandbox-worker.mjs';
import health from './remote-health.mjs';
export default {
  async fetch(request,env) {
    if(env.SANDBOX_ENABLED !== 'true' || !env.SANDBOX_DB)
      return Response.json({error:'sandbox_disabled'},{status:404,headers:{'Cache-Control':'no-store'}});
    // Binding name alone is not proof of isolation. Do not query or mutate
    // account tables unless the database has the sandbox-only marker.
    try {
      const row = await env.SANDBOX_DB.prepare(
        "SELECT marker FROM sandbox_identity WHERE marker=?"
      ).bind("star-catcher-sandbox-v1").first();
      if(row?.marker !== "star-catcher-sandbox-v1") throw new Error("Missing marker");
    } catch {
      return Response.json({error:'sandbox_identity_missing'},{status:503,headers:{'Cache-Control':'no-store'}});
    }
    if(new URL(request.url).pathname === '/health') return health.fetch(request,env);
    return sandbox.fetch(request,env);
  }
};
