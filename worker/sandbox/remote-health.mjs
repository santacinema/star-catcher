// Isolated health probe. No account data, payments, or writes.
const names = ['auth_identities','auth_rate_limits','login_tickets','oauth_states','payment_events','payment_orders','payment_products','player_entitlements','player_saves','sessions','users'];
const reply = (data,status=200) => Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
export default { async fetch(request,env) {
  const path = new URL(request.url).pathname;
  if (request.method !== 'GET' || path !== '/health') return reply({error:'not_found'},404);
  if (!env.SANDBOX_DB) return reply({status:'unavailable',sandbox:true},503);
  try {
    const tables = await env.SANDBOX_DB.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
    const ready = names.every(name => tables.results.some(row => row.name === name));
    const product = await env.SANDBOX_DB.prepare("SELECT amount_minor,currency,active FROM payment_products WHERE sku=?").bind('astral_titan').first();
    const ok = ready && product?.amount_minor === 49900 && product?.currency === 'RUB' && product?.active === 1;
    return reply({status:ok?'ok':'unavailable',sandbox:true,schemaReady:ready,catalogReady:!!ok},ok?200:503);
  } catch { return reply({status:'unavailable',sandbox:true},503); }
}};
