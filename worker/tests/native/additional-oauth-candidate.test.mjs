import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import {Miniflare} from 'miniflare';
import {createAdditionalOAuthCandidate} from '../../sandbox/additional-oauth-candidate.mjs';
import {s256} from '../../sandbox/additional-provider-contracts.mjs';
import {makeMockIssuer} from '../helpers/mock-oidc.mjs';
import deployedSandbox from '../../sandbox/entry.mjs';
const API='https://star-catcher-sandbox-api.santacinema.workers.dev',ORIGIN='https://star-catcher-preview.santacinema.workers.dev';
const hash=v=>createHash('sha256').update(v).digest('hex'),random=()=>randomBytes(32).toString('hex');
const cfg=Object.fromEntries(['google','vk'].map(p=>[p,{clientId:'mock-'+p+'-client',redirectUri:API+'/auth/'+p+'/callback'}]));
test('mock-only additional OAuth flow with native isolated D1',async t=>{
 const mf=new Miniflare({host:'127.0.0.1',port:0,telemetry:{enabled:false},enableDevRegistry:false,
  workers:[{config:{name:'mock-additional-oauth',compatibilityDate:'2025-12-01',manifest:{mainModule:'test.mjs',modules:{'test.mjs':{type:'esm',contents:'export default {fetch(){return new Response("mock-only")}}'} }},env:{DB:{type:'d1',id:'local-additional-oauth-fixture'}}}}]});t.after(()=>mf.dispose());
 const db=await mf.getD1Database('DB'),issuer=await makeMockIssuer();
 for(const path of ['../../sandbox/bootstrap-auth.sql','../../migrations/0002_auth_rate_limits.sql','../../sandbox/identity.sql','../../sandbox/additional-oauth-mock.sql']){
  const sql=readFileSync(new URL(path,import.meta.url),'utf8').replace(/^--.*$/gm,'').split(';').map(x=>x.trim()).filter(Boolean);
  await db.batch(sql.map(s=>db.prepare(s)));
 }
 let tick=Math.floor(Date.now()/1000),providerCalls=0,profileCalls=0;
 const codes=new Map(),vkTokens=new Map();
 function adapter(provider){return {
  async exchange(args){
   providerCalls++;const i=codes.get(args.code);if(!i)throw Error('code invalid');codes.delete(args.code);
   assert.equal(i.provider,provider);assert.equal(args.state,i.state);assert.equal(args.redirectUri,cfg[provider].redirectUri);assert.equal(args.clientId,cfg[provider].clientId);
   assert.match(args.codeVerifier,/^[A-Za-z0-9_-]{43,128}$/);assert.equal(await s256(args.codeVerifier),i.challenge);
   if(provider==='google')return {id_token:await issuer.sign({iss:'https://accounts.google.com',aud:args.clientId,sub:i.subject,nonce:i.nonce,iat:tick-1,exp:tick+300,email:'same@example.invalid',...i.overrides}),access_token:'not-persisted',refresh_token:'not-persisted'};
   assert.equal(args.deviceId,i.deviceId);
   const token=random();vkTokens.set(token,{user:{user_id:i.profileId??String(i.subject),email:'same@example.invalid'}});
   return {state:i.state,token_type:'Bearer',user_id:i.subject,access_token:token,expires_in:300,refresh_token:'not-persisted',...i.overrides};
  },
  jwks:async()=>issuer.jwks,
  userInfo:async({accessToken,clientId})=>{profileCalls++;assert.equal(clientId,cfg.vk.clientId);const profile=vkTokens.get(accessToken);vkTokens.delete(accessToken);return profile;}
 };}
 const adapters={google:adapter('google'),vk:adapter('vk')};
 const candidate=createAdditionalOAuthCandidate({mockOnly:true,adapters,configs:cfg,now:()=>tick});
 const env={SANDBOX_ENABLED:'true',SANDBOX_PREVIEW_ENABLED:'true',SANDBOX_ADDITIONAL_OAUTH_MOCK_ENABLED:'true',SANDBOX_GOOGLE_MOCK_ENABLED:'true',SANDBOX_VK_MOCK_ENABLED:'true',SANDBOX_DB:db};
 const req=(path,options={},settings=env,worker=candidate)=>worker.fetch(new Request(API+path,options),settings);
 const post=(path,b,token,settings=env)=>req(path,{method:'POST',headers:{Origin:ORIGIN,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(b)},settings);
 const count=async(table)=>Number((await db.prepare('SELECT COUNT(*) AS n FROM '+table).first()).n);
 const userFor=async token=>(await db.prepare('SELECT user_id FROM sessions WHERE token_hash=?').bind(hash(token)).first())?.user_id;
 async function begin(provider,{token,verifier=random(),subject=provider==='google'?'google-subject':42,overrides={},profileId}={}){
  const start=token?await post('/auth/'+provider+'/link/start',{challenge:hash(verifier)},token):await req('/auth/'+provider+'/start?challenge='+hash(verifier));
  assert.equal(start.status,token?200:302);
  const target=new URL(token?(await start.json()).authorizeUrl:start.headers.get('Location'));
  assert.equal(target.origin,'https://oauth-mock.invalid');assert.equal(target.pathname,'/'+provider+'/authorize');
  const q=target.searchParams;assert.equal(q.get('client_id'),cfg[provider].clientId);assert.equal(q.get('redirect_uri'),cfg[provider].redirectUri);
  assert.equal(q.get('response_type'),'code');assert.equal(q.get('code_challenge_method'),'S256');assert.match(q.get('state'),/^[a-f0-9]{64}$/);assert.match(q.get('code_challenge'),/^[A-Za-z0-9_-]{43}$/);
  if(provider==='google'){assert.equal(q.get('scope'),'openid');assert.match(q.get('nonce'),/^[a-f0-9]{64}$/);assert.equal(q.has('access_type'),false);}
  assert.match(start.headers.get('Set-Cookie'),/HttpOnly; Secure; SameSite=Lax/);
  const cookie=start.headers.get('Set-Cookie').split(';')[0],code='mock-'+random(),deviceId='device-'+random().slice(0,12);
  codes.set(code,{provider,state:q.get('state'),nonce:q.get('nonce'),challenge:q.get('code_challenge'),deviceId,subject,overrides,profileId});
  const callback='/auth/'+provider+'/callback?'+new URLSearchParams({state:q.get('state'),code,...(provider==='vk'?{device_id:deviceId}:{})});
  return {callback,cookie,verifier,state:q.get('state'),code,provider};
 }
 const finish=(tx,path=tx.callback,cookie=tx.cookie,settings=env)=>req(path,{headers:cookie?{Cookie:cookie}:{}},settings);
 function fragment(r,key){assert.equal(r.status,302);const u=new URL(r.headers.get('Location'));assert.equal(u.origin,ORIGIN);assert.equal(u.search,'');return new URLSearchParams(u.hash.slice(1)).get(key);}
 const trade=(ticket,verifier,settings=env)=>post('/api/auth/exchange',{ticket,verifier},undefined,settings);
 const complete=(provider,ticket,verifier,token)=>post('/auth/'+provider+'/link/complete',{ticket,verifier},token);
 async function login(provider,opts={}){
  const tx=await begin(provider,opts),ticket=fragment(await finish(tx),'auth_ticket');assert.match(ticket,/^[a-f0-9]{64}$/);
  const r=await trade(ticket,tx.verifier);assert.equal(r.status,200);const data=await r.json();assert.equal(data.expiresAt,tick+900);return {token:data.accessToken,user:await userFor(data.accessToken)};
 }
 await t.test('fail closed: no flags, no fixture, no real IDs, wrong origin/host, no deployed routes',async()=>{
  for(const settings of [{...env,SANDBOX_ADDITIONAL_OAUTH_MOCK_ENABLED:undefined},{...env,SANDBOX_GOOGLE_MOCK_ENABLED:undefined},{...env,SANDBOX_PREVIEW_ENABLED:undefined},{...env,SANDBOX_ENABLED:undefined}])
   assert.equal((await req('/auth/google/start?challenge='+hash(random()),{},settings)).status,404);
  const realConfig=createAdditionalOAuthCandidate({mockOnly:true,adapters,configs:{...cfg,google:{...cfg.google,clientId:'real-client.apps.googleusercontent.com'}}});
  assert.equal((await req('/auth/google/start?challenge='+hash(random()),{},env,realConfig)).status,404);
  const wrongRedirect=createAdditionalOAuthCandidate({mockOnly:true,adapters,configs:{...cfg,google:{...cfg.google,redirectUri:'https://evil.invalid/cb'}}});
  assert.equal((await req('/auth/google/start?challenge='+hash(random()),{},env,wrongRedirect)).status,404);
  assert.equal((await req('/auth/google/start?challenge='+hash(random()),{},env,createAdditionalOAuthCandidate({adapters,configs:cfg}))).status,404);
  assert.equal((await req('/auth/google/start?challenge='+hash(random()),{headers:{Origin:'https://evil.invalid'}})).status,403);
  assert.equal((await candidate.fetch(new Request('https://star-catcher-api.santacinema.workers.dev/auth/google/start'),env)).status,404);
  await db.prepare('DELETE FROM additional_oauth_fixture').run();
  assert.equal((await req('/auth/google/start?challenge='+hash(random()))).status,503);
  await db.prepare("INSERT INTO additional_oauth_fixture VALUES ('local-mock-only-v1')").run();
  assert.equal((await req('/auth/google/start?challenge='+hash(random()),{},env,deployedSandbox)).status,403);
  for(const provider of ['google','vk'])assert.equal((await req('/auth/'+provider+'/start?challenge='+hash(random()),{headers:{Origin:ORIGIN}},env,deployedSandbox)).status,404);
  assert.equal(await count('additional_oauth_states'),0);
 });
 await t.test('Google: cookie/state/provider binding, atomic replay, PKCE, ticket proof and session',async()=>{
  const tx=await begin('google'),other=await begin('google',{subject:'other-google'});
  const calls=providerCalls;
  assert.equal((await finish(tx,tx.callback,other.cookie)).status,400);
  assert.equal((await finish(tx,tx.callback.replace('/google/','/vk/'))).status,400);
  assert.equal((await finish(tx,tx.callback+'&state='+tx.state)).status,400);
  assert.equal(providerCalls,calls);
  const results=await Promise.all([finish(tx),finish(tx)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[302,400]);assert.equal(providerCalls,calls+1);
  const ticket=fragment(results.find(r=>r.status===302),'auth_ticket');
  assert.equal((await trade(ticket,random())).status,401);
  assert.equal((await trade(ticket,tx.verifier,{...env,SANDBOX_GOOGLE_MOCK_ENABLED:'false'})).status,401);
  // A candidate ticket cannot be redeemed by the existing deployed exchange.
  assert.equal((await deployedSandbox.fetch(new Request(API+'/api/auth/exchange',{method:'POST',headers:{Origin:ORIGIN,'Content-Type':'application/json'},body:JSON.stringify({ticket,verifier:tx.verifier})}),{...env,SANDBOX_YANDEX_ENABLED:'false'})).status,404);
  const exchanges=await Promise.all([trade(ticket,tx.verifier),trade(ticket,tx.verifier)]);
  assert.deepEqual(exchanges.map(r=>r.status).sort(),[200,401]);const data=await exchanges.find(r=>r.status===200).json();assert.equal(data.expiresAt,tick+900);
  assert.equal(await count('users'),1);assert.equal(await count('sessions'),1);assert.equal(await count('login_tickets'),0);
 });
 await t.test('bad provider proof, malformed code, denied consent, expired state/ticket, PKCE mismatch',async()=>{
  const before=await count('users');
  for(const overrides of [{nonce:'wrong'},{aud:'other-client'},{iss:'https://evil.invalid'},{exp:tick-1}]){
   const tx=await begin('google',{subject:'untrusted',overrides});
   assert.equal(fragment(await finish(tx),'login_error'),'invalid_provider_proof');assert.equal((await finish(tx)).status,400);
  }
  const duplicate=await begin('google',{subject:'untrusted'});assert.equal(fragment(await finish(duplicate,duplicate.callback+'&code=duplicate'),'login_error'),'invalid_callback');
  const denied=await begin('google');assert.equal(fragment(await finish(denied,duplicate.callback.split('?')[0]+'?state='+denied.state+'&error=access_denied'),'login_error'),'provider_denied');
  const pkce=await begin('google',{subject:'untrusted'});codes.get(pkce.code).challenge='wrong';assert.equal(fragment(await finish(pkce),'login_error'),'invalid_provider_proof');
  const expired=await begin('google');tick+=601;assert.equal((await finish(expired)).status,400);
  const good=await begin('google'),ticket=fragment(await finish(good),'auth_ticket');tick+=91;assert.equal((await trade(ticket,good.verifier)).status,401);
  assert.equal(await count('users'),before);
 });
 let a,b;
 await t.test('same provider identity stable; VK verified subject independent of email',async()=>{
  a=await login('google');
  const again=await login('google');assert.equal(a.user,again.user);assert.notEqual(a.token,again.token);
  const before=await count('users');
  for(const opts of [{subject:43,profileId:'44'},{subject:43,overrides:{state:'wrong'}},{subject:43,overrides:{user_id:9007199254740992}}]){
   const bad=await begin('vk',opts);assert.equal(fragment(await finish(bad),'login_error'),'invalid_provider_proof');
  }
  const missing=await begin('vk',{subject:43});const beforeCalls=providerCalls;
  assert.equal(fragment(await finish(missing,missing.callback.replace(/&device_id=[^&]+/,'')),'login_error'),'invalid_callback');assert.equal(providerCalls,beforeCalls);
  const invalid=await begin('vk',{subject:43});assert.equal(fragment(await finish(invalid,invalid.callback.replace(/device_id=[^&]+/,'device_id=wrong')),'login_error'),'invalid_provider_proof');
  assert.equal(await count('users'),before);
  b=await login('vk');assert.notEqual(a.user,b.user);assert.equal((await login('vk')).user,b.user);assert.ok(profileCalls>=2);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM auth_identities WHERE email IS NOT NULL').first()).n,0);
 });
 await t.test('authenticated link: explicit same browser and original session, no foreign merges, one-use',async()=>{
  assert.equal((await post('/auth/vk/link/start',{challenge:hash(random())})).status,401);
  assert.equal((await post('/auth/vk/link/start',{challenge:hash(random()),userId:b.user},a.token)).status,400);
  const foreign=await begin('vk',{token:a.token}),foreignTicket=fragment(await finish(foreign),'link_ticket');
  assert.equal((await complete('vk',foreignTicket,foreign.verifier,a.token)).status,409);
  assert.equal((await complete('vk',foreignTicket,foreign.verifier,a.token)).status,401);
  assert.equal((await db.prepare("SELECT user_id FROM auth_identities WHERE provider='vk' AND provider_subject='42'").first()).user_id,b.user);
  const link=await begin('vk',{token:a.token,subject:77}),ticket=fragment(await finish(link),'link_ticket');
  assert.equal(await count('users'),2);
  assert.equal((await trade(ticket,link.verifier)).status,401);
  assert.equal((await complete('vk',ticket,link.verifier,b.token)).status,401);
  const secondSession=await login('google');
  assert.equal((await complete('vk',ticket,link.verifier,secondSession.token)).status,401);
  assert.equal((await complete('vk',ticket,random(),a.token)).status,401);
  const results=await Promise.all([complete('vk',ticket,link.verifier,a.token),complete('vk',ticket,link.verifier,a.token)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,401]);
  assert.equal((await login('vk',{subject:77})).user,a.user);
  assert.equal(await count('users'),2);
  // Reverse direction: VK-authenticated user cannot claim Google's existing sub.
  const gForeign=await begin('google',{token:b.token}),gForeignTicket=fragment(await finish(gForeign),'link_ticket');
  assert.equal((await complete('google',gForeignTicket,gForeign.verifier,b.token)).status,409);
  const gNew=await begin('google',{token:b.token,subject:'google-b-linked'}),gTicket=fragment(await finish(gNew),'link_ticket');
  assert.equal((await complete('vk',gTicket,gNew.verifier,b.token)).status,401);
  assert.equal((await complete('google',gTicket,gNew.verifier,b.token)).status,200);
  assert.equal((await login('google',{subject:'google-b-linked'})).user,b.user);
  assert.equal(await count('users'),2);
  // Cross-provider login with matching e-mail only did not merge; successful link required both proofs.
  assert.equal((await db.prepare("SELECT user_id FROM auth_identities WHERE provider='vk' AND provider_subject='42'").first()).user_id,b.user);
 });
 await t.test('link session expiry, revoked session, disabled provider and competing claims',async()=>{
  const dying=await login('google'),before=await count('auth_identities');
  const tx=await begin('vk',{token:dying.token,subject:99}),ticket=fragment(await finish(tx),'link_ticket');
  await db.prepare('UPDATE sessions SET revoked_at=? WHERE token_hash=?').bind(tick,hash(dying.token)).run();
  assert.equal((await complete('vk',ticket,tx.verifier,dying.token)).status,401);
  const short=await login('google'),pending=await begin('vk',{token:short.token,subject:98});
  await db.prepare('UPDATE sessions SET expires_at=? WHERE token_hash=?').bind(tick,hash(short.token)).run();
  assert.equal(fragment(await finish(pending),'login_error'),'link_session_expired');
  assert.equal(await count('auth_identities'),before);
  const freshA=await login('google'),freshB=await login('vk');
  const disabled=await begin('vk',{token:freshA.token,subject:101}),dt=fragment(await finish(disabled),'link_ticket');
  assert.equal((await post('/auth/vk/link/complete',{ticket:dt,verifier:disabled.verifier},freshA.token,{...env,SANDBOX_VK_MOCK_ENABLED:'false'})).status,404);
  tick+=91;
  assert.equal((await complete('vk',dt,disabled.verifier,freshA.token)).status,401);
  assert.equal(await count('auth_identities'),before);
  const x=await begin('vk',{token:freshA.token,subject:100}),y=await begin('vk',{token:freshB.token,subject:100});
  const xt=fragment(await finish(x),'link_ticket'),yt=fragment(await finish(y),'link_ticket');
  const result=await Promise.all([complete('vk',xt,x.verifier,freshA.token),complete('vk',yt,y.verifier,freshB.token)]);
  assert.deepEqual(result.map(r=>r.status).sort(),[200,409]);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM auth_identities WHERE provider='vk' AND provider_subject='100'").first()).n,1);
  assert.equal(await count('users'),2);
 });
});
