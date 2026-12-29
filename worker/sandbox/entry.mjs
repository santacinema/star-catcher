// Future full sandbox deployment entry. No production config / OAuth endpoints.
import sandbox from '../sandbox-worker.mjs';
import health from './remote-health.mjs';
export default {
  async fetch(request,env) {
    if(env.SANDBOX_ENABLED !== 'true' || !env.SANDBOX_DB)
      return Response.json({error:'sandbox_disabled'},{status:404,headers:{'Cache-Control':'no-store'}});
    if(new URL(request.url).pathname === '/health') return health.fetch(request,env);
    return sandbox.fetch(request,env);
  }
};
