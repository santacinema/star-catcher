import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Miniflare} from 'miniflare';
import baseWorker from '../../sandbox/entry.mjs';
import {createGoogleSandboxEntry} from '../../google-oidc-candidate/google-login.mjs';
const api='https://star-catcher-sandbox-api.santacinema.workers.dev',origin='https://star-catcher-preview.santacinema.workers.dev';
const hash=v=>createHash('sha256').update(v).digest('hex'),pkce=v=>createHash('sha256').update(v).digest('base64url');
test('Google sandbox login, real native D1, existing sessions and save API',async t=>{
 const mf=new Miniflare({host:'127.0.0.1',port:0,telemetry:{enabled:false},enableDevRegistry:false,
  workers:[{config:{name:'oauth-google-local',compatibilityDate:'2025-12-01',manifest:{mainModule:'test.mjs',modules:{'test.mjs':{type:'esm',contents:'export default {fetch(){return new Response("test-only")}}'} }},env:{DB:{type:'d1',id:'oauth-google-local'}}}}]});t.after(()=>mf.dispose());
 const db=await mf.getD1Database('DB');
 for(const path of ['../../sandbox/bootstrap-auth.sql','../../migrations/0002_auth_rate_limits.sql','../../migrations/0003_player_saves.sql','../../sandbox/identity.sql','../../google-oidc-candidate/google-schema.sql']){
  const statements=readFileSync(new URL(path,import.meta.url),'utf8').replace(/^--.*$/gm,'').split(';').map(s=>s.trim()).filter(Boolean);await db.batch(statements.map(s=>db.prepare(s)));
 }
 let tick=Math.floor(Date.now()/1000),calls=0,ip=0;
 const codes=new Map();
 const worker=createGoogleSandboxEntry({baseWorker,now:()=>tick,providerFactory({clientId,clientSecret}){
  assert.equal(clientId,'test-client');assert.equal(clientSecret,'test-secret');
  return {authorizeUrl({state,nonce,codeChallenge}){const target=new URL('https://google-mock.invalid/authorize');target.search=new URLSearchParams({state,nonce,challenge:codeChallenge}).toString();return target.toString();},
   exchangeAndVerify:async({code,codeVerifier,nonce})=>{calls++;const v=codes.get(code);assert.ok(v);codes.delete(code);
    assert.equal(v.challenge,pkce(codeVerifier));assert.equal(v.nonce,nonce);if(v.reject)throw Error('provider denied');return v.subject;}};
 }});
 const env={SANDBOX_ENABLED:'true',SANDBOX_PREVIEW_ENABLED:'true',SANDBOX_GOOGLE_ENABLED:'true',SANDBOX_DB:db,
  SANDBOX_GOOGLE_CLIENT_ID:'test-client',SANDBOX_GOOGLE_CLIENT_SECRET:'test-secret'};
 const get=(path,options={},settings=env)=>worker.fetch(new Request(api+path,options),settings);
 const provider=settings=>get('/api/auth/providers',{headers:{Origin:origin}},settings);
 const count=async table=>Number((await db.prepare('SELECT COUNT(*) AS n FROM '+table).first()).n);
 const exchange=(ticket,verifier,settings=env,source=origin)=>get('/api/auth/google/exchange',{method:'POST',headers:{Origin:source,'Content-Type':'application/json','CF-Connecting-IP':'test-ip-'+(++ip)},body:JSON.stringify({ticket,verifier})},settings);
 async function begin({verifier='a'.repeat(64),subject='google-subject',reject=false}={}){
  const res=await get('/auth/google/start?challenge='+hash(verifier),{headers:{'CF-Connecting-IP':'test-ip-'+(++ip)}});
  assert.equal(res.status,302);const u=new URL(res.headers.get('Location'));assert.equal(u.origin,'https://google-mock.invalid');
  const state=u.searchParams.get('state'),code='code-'+ip,cookie=res.headers.get('Set-Cookie');
  assert.match(cookie,/Secure; HttpOnly; SameSite=Lax/);
  codes.set(code,{challenge:u.searchParams.get('challenge'),nonce:u.searchParams.get('nonce'),subject,reject});
  return {path:'/auth/google/callback?state='+state+'&code='+code,cookie:cookie.split(';')[0],verifier,state};
 }
 const finish=(tx,path=tx.path,cookie=tx.cookie,settings=env)=>get(path,{headers:{Cookie:cookie,'CF-Connecting-IP':'test-ip-'+(++ip)}},settings);
 function fragment(res,key){assert.equal(res.status,302);const u=new URL(res.headers.get('Location'));assert.equal(u.origin,origin);assert.equal(u.search,'');return new URLSearchParams(u.hash.slice(1)).get(key);}
 const configOff={...env,SANDBOX_GOOGLE_ENABLED:'false'};
 await t.test('disabled and wrong origins/marker fail closed; existing discovery unchanged',async()=>{
  assert.deepEqual(await(await provider(configOff)).json(),{yandex:false});assert.deepEqual(await(await provider(env)).json(),{yandex:false,google:true});
  for(const settings of [configOff,{...env,SANDBOX_ENABLED:'false'},{...env,DB:db},{...env,SANDBOX_GOOGLE_CLIENT_SECRET:undefined}]){
   assert.equal((await get('/auth/google/start?challenge='+hash('a'.repeat(64)),{},settings)).status,404);
  }
  assert.equal((await get('/auth/google/start?challenge='+hash('a'.repeat(64)),{headers:{Origin:'https://evil.invalid'}})).status,403);
  assert.equal((await worker.fetch(new Request('https://star-catcher-api.santacinema.workers.dev/auth/google/start'),env)).status,404);
  await db.prepare('DELETE FROM google_oauth_identity').run();assert.equal((await get('/auth/google/start')).status,404);assert.deepEqual(await(await provider(env)).json(),{yandex:false});await db.prepare("INSERT INTO google_oauth_identity VALUES ('star-catcher-google-oauth-v1')").run();
  assert.equal((await get('/auth/google/start?challenge=invalid')).status,400);
  assert.equal((await get('/api/auth/google/exchange',{method:'OPTIONS',headers:{Origin:origin}})).status,204);
 });
 await t.test('state, cookie, PKCE, one-use redemption, concurrent callbacks and account isolation',async()=>{
  await db.batch([db.prepare("INSERT INTO users(id) VALUES ('yandex-user')"),db.prepare("INSERT INTO auth_identities(id,user_id,provider,provider_subject,email) VALUES ('existing','yandex-user','yandex','google-subject','same@example.invalid')")]);
  const a=await begin(),b=await begin({verifier:'b'.repeat(64)});const before=calls;
  assert.equal(fragment(await finish(a,a.path,b.cookie),'login_error'),'invalid_google_state');assert.equal(calls,before);
  assert.equal(fragment(await finish(a,a.path+'&state='+a.state),'login_error'),'invalid_google_state');
  const results=await Promise.all([finish(a),finish(a)]);const ticket=results.map(r=>fragment(r,'google_ticket')).find(Boolean);assert.match(ticket,/^[a-f0-9]{64}$/);assert.equal(calls,before+1);
  assert.equal(await count('users'),1);
  assert.equal((await exchange(ticket,'b'.repeat(64))).status,401);
  assert.equal((await exchange(ticket,a.verifier,configOff)).status,404);
  assert.equal((await exchange(ticket,a.verifier,env,'https://evil.invalid')).status,403);
  // A Google ticket is not a Yandex ticket.
  assert.equal((await get('/api/auth/exchange',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({ticket,verifier:a.verifier})},{...env,SANDBOX_YANDEX_ENABLED:'true',SANDBOX_YANDEX_CLIENT_ID:'test',SANDBOX_YANDEX_CLIENT_SECRET:'test'})).status,401);
  const x=await Promise.all([exchange(ticket,a.verifier),exchange(ticket,a.verifier)]);assert.deepEqual(x.map(r=>r.status).sort(),[200,401]);
  const session=await x.find(r=>r.status===200).json();assert.equal(session.expiresAt,tick+900);
  const auth={Origin:origin,Authorization:'Bearer '+session.accessToken};
  const me=await(await get('/api/me',{headers:auth})).json();assert.notEqual(me.user.id,'yandex-user');
  const save=await(await get('/api/save',{headers:auth})).json();assert.equal(save.version,0);
  assert.equal((await db.prepare("SELECT email FROM auth_identities WHERE provider='google'").first()).email,null);
  const bt=fragment(await finish(b),'google_ticket'),second=await(await exchange(bt,b.verifier)).json();
  assert.notEqual(second.accessToken,session.accessToken);assert.equal((await(await get('/api/me',{headers:{Origin:origin,Authorization:'Bearer '+second.accessToken}})).json()).user.id,me.user.id);assert.equal(await count('users'),2);
  assert.equal((await get('/api/logout',{method:'POST',headers:auth})).status,200);assert.equal((await get('/api/me',{headers:auth})).status,401);
 });
 await t.test('provider rejection, expired state/ticket, rate limiting, no new accounts on unredeemed ticket',async()=>{
  const rejected=await begin({subject:'bad',reject:true});assert.equal(fragment(await finish(rejected),'login_error'),'invalid_google_proof');
  const expired=await begin({subject:'expired'});tick+=601;assert.equal(fragment(await finish(expired),'login_error'),'invalid_google_state');
  const valid=await begin({subject:'unredeemed'}),ticket=fragment(await finish(valid),'google_ticket');tick+=91;assert.equal((await exchange(ticket,valid.verifier)).status,401);assert.equal(await count('users'),2);
  let r;for(let i=0;i<11;i++)r=await get('/auth/google/start?challenge='+hash('a'.repeat(64)),{headers:{'CF-Connecting-IP':'rate-test'}});
  assert.equal(r.status,429);assert.ok(Number(r.headers.get('Retry-After'))>0);
 });
});
