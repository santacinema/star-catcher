import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Miniflare} from 'miniflare';
import worker from '../../sandbox/entry.mjs';
const origin='https://star-catcher-preview.santacinema.workers.dev',api='https://star-catcher-sandbox-api.santacinema.workers.dev';
const hash=x=>createHash('sha256').update(x).digest('hex');
test('sandbox-only Yandex callback binds ticket to initiating browser and same provider user',async t=>{
 const mf=new Miniflare({host:'127.0.0.1',port:0,telemetry:{enabled:false},enableDevRegistry:false,
  workers:[{config:{name:'oauth-preview-test',compatibilityDate:'2025-12-01',manifest:{mainModule:'test.mjs',modules:{'test.mjs':{type:'esm',contents:'export default {fetch(){return new Response("test-only")}}'} }},env:{DB:{type:'d1',id:'oauth-preview-test'}}}}]});t.after(()=>mf.dispose());
 const db=await mf.getD1Database('DB');
 for(const file of ['../sandbox/bootstrap-auth.sql','0002_auth_rate_limits.sql','0003_player_saves.sql','0004_payment_sandbox.sql','../sandbox/identity.sql']){
  const statements=readFileSync(new URL('../../migrations/'+file,import.meta.url),'utf8').replace(/^--.*$/gm,'').split(';').map(x=>x.trim()).filter(Boolean);
  await db.batch(statements.map(s=>db.prepare(s)));
 }
 const env={SANDBOX_ENABLED:'true',SANDBOX_PREVIEW_ENABLED:'true',SANDBOX_DB:db,SANDBOX_YANDEX_ENABLED:'true',SANDBOX_YANDEX_CLIENT_ID:'synthetic-id',SANDBOX_YANDEX_CLIENT_SECRET:'synthetic-secret'};
 const get=(path,options={},settings=env)=>worker.fetch(new Request(api+path,options),settings);
 const provider=()=>get('/api/auth/providers',{headers:{Origin:origin}});
 assert.deepEqual(await(await provider()).json(),{yandex:true});
 assert.equal((await get('/auth/yandex/start',{},{...env,SANDBOX_YANDEX_ENABLED:'false'})).status,404);
 assert.equal((await get('/auth/yandex/start',{},{...env,SANDBOX_YANDEX_CLIENT_SECRET:undefined})).status,404);
 assert.equal((await get('/auth/yandex/start',{headers:{Origin:'https://evil.invalid'}})).status,403);
 assert.equal((await get('/auth/yandex/start')).status,400);
 const choiceQuery='/auth/yandex/start?challenge='+hash('c'.repeat(64));
 const normal=await get(choiceQuery);assert.equal(normal.status,302);assert.equal(new URL(normal.headers.get('Location')).searchParams.has('force_confirm'),false);
 const selected=await get(choiceQuery+'&choose=1');assert.equal(selected.status,302);assert.equal(new URL(selected.headers.get('Location')).searchParams.get('force_confirm'),'yes');
 for(const flag of ['&choose=0','&choose=1&choose=1','&choose=evil'])assert.equal((await get(choiceQuery+flag)).status,400);
 const preflight=await get('/api/auth/exchange',{method:'OPTIONS',headers:{Origin:origin}});
 assert.equal(preflight.status,204);assert.equal(preflight.headers.get('Access-Control-Allow-Origin'),origin);
 let providerCalls=0;
 const nativeFetch=globalThis.fetch;
 globalThis.fetch=async (url,options)=>{
  if(String(url)==='https://oauth.yandex.ru/token'){providerCalls++;assert.equal(options.body.get('client_secret'),'synthetic-secret');return Response.json({access_token:'synthetic-provider-token'});}
  if(String(url)==='https://login.yandex.ru/info?format=json'){providerCalls++;return Response.json({id:'synthetic-provider-subject',default_email:'not-stored@example.invalid'});}
  return nativeFetch(url,options);
 };
 t.after(()=>{globalThis.fetch=nativeFetch});
 async function login(verifier){
  const start=await get('/auth/yandex/start?challenge='+hash(verifier));
  assert.equal(start.status,302);const next=new URL(start.headers.get('Location'));
  assert.equal(next.origin,'https://oauth.yandex.ru');assert.equal(next.searchParams.get('redirect_uri'),api+'/auth/yandex/callback');
  const cookie=start.headers.get('Set-Cookie').split(';')[0];
  const callback=await get('/auth/yandex/callback?state='+next.searchParams.get('state')+'&code=synthetic-code',{headers:{Cookie:cookie}});
  assert.equal(callback.status,302);const result=new URL(callback.headers.get('Location'));assert.equal(result.origin,origin);assert.equal(result.search,'');
  const ticket=new URLSearchParams(result.hash.slice(1)).get('auth_ticket');assert.match(ticket,/^[a-f0-9]{64}$/);
  const exchange=v=>get('/api/auth/exchange',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({ticket,verifier:v})});
  assert.equal((await exchange('f'.repeat(64))).status,401);
  const accepted=await exchange(verifier);assert.equal(accepted.status,200);assert.equal(accepted.headers.get('Access-Control-Allow-Origin'),origin);
  const token=(await accepted.json()).accessToken;assert.match(token,/^[a-f0-9]{64}$/);
  assert.equal((await exchange(verifier)).status,401);
  const me=await get('/api/me',{headers:{Origin:origin,Authorization:'Bearer '+token}});assert.equal(me.status,200);return {id:(await me.json()).user.id,token};
 }
 const a=await login('a'.repeat(64)),b=await login('b'.repeat(64));assert.equal(a.id,b.id);assert.notEqual(a.token,b.token);
 assert.equal(providerCalls,4);
 const identity=await db.prepare("SELECT email, provider_subject FROM auth_identities WHERE user_id=?").bind(a.id).first();
 assert.equal(identity.email,null);assert.equal(identity.provider_subject,'synthetic-provider-subject');
 const failed=await get('/auth/yandex/callback?state=bad');assert.equal(new URL(failed.headers.get('Location')).hash,'#login_error=invalid_or_expired_state');
});
