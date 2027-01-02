import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Miniflare} from 'miniflare';
import {createReleaseWorker} from '../worker.mjs';
import {createReleaseAccountClient} from '../../../src/cloud-save/release-account-client.mjs';
import {RELEASE_PROFILES} from '../../../src/cloud-save/release-profiles.mjs';
import {readSafeLocal} from '../../../src/cloud-save/safe-sync.mjs';
const {app:APP,api:API}=RELEASE_PROFILES.preview,ORIGIN=new URL(APP).origin;
const digest=(v,format='hex')=>createHash('sha256').update(v).digest(format);
test('release preview routes on disposable native D1',async t=>{
  const mf=new Miniflare({host:'127.0.0.1',port:0,telemetry:{enabled:false},enableDevRegistry:false,
    workers:[{config:{name:'release-preview-local',compatibilityDate:'2025-12-01',manifest:{mainModule:'test.mjs',modules:{'test.mjs':{type:'esm',contents:'export default {fetch(){return new Response("test-only")}}'} }},env:{DB:{type:'d1',id:'release-preview-local'}}}}]});
  t.after(()=>mf.dispose());
  const db=await mf.getD1Database('DB');
  const sql=readFileSync(new URL('../schema.sql',import.meta.url),'utf8').replace(/^--.*$/gm,'').split(';').map(s=>s.trim()).filter(Boolean);
  await db.batch(sql.map(s=>db.prepare(s)));
  let tick=1700000000,serial=0,providerCalls=0;
  const codes=new Map();
  const factory=p=>({clientId})=>({
    authorizeUrl({state,nonce,codeChallenge,choose}){const target=new URL('https://'+p+'.fixture.invalid/authorize');target.search=new URLSearchParams({state,nonce,challenge:codeChallenge,choose:String(choose)});return target.toString();},
    async exchangeAndVerify({code,codeVerifier,nonce}){providerCalls++;const tx=codes.get(code);assert.ok(tx);codes.delete(code);
      assert.equal(tx.clientId,clientId);assert.equal(digest(codeVerifier,'base64url'),tx.challenge);assert.equal(nonce,tx.nonce);
      if(tx.reject)throw Error('rejected');return tx.subject;}
  });
  const worker=createReleaseWorker({providerFactories:{yandex:factory('yandex'),google:factory('google')},now:()=>tick});
  const env={RELEASE_ENABLED:'true',RELEASE_DB:db,RELEASE_YANDEX_ENABLED:'true',RELEASE_YANDEX_CLIENT_ID:'y-test',RELEASE_YANDEX_CLIENT_SECRET:'fixture',
    RELEASE_GOOGLE_ENABLED:'true',RELEASE_GOOGLE_CLIENT_ID:'g-test',RELEASE_GOOGLE_CLIENT_SECRET:'fixture'};
  const call=(path,{headers={},...options}={},settings=env,host=API)=>worker.fetch(new Request(host+path,{...options,headers:{'CF-Connecting-IP':'test-ip-'+(++serial),...headers}}),settings);
  const api=(path,options={},settings=env)=>call(path,{...options,headers:{Origin:ORIGIN,...Object.fromEntries(new Headers(options.headers))}},settings);
  const providerPath=p=>p==='yandex'?'/api/auth/exchange':'/api/auth/google/exchange';
  const exchange=(p,ticket,verifier,settings=env)=>api(providerPath(p),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket,verifier})},settings);
  const fragment=(r,k)=>{assert.equal(r.status,302);const u=new URL(r.headers.get('Location'));assert.equal(u.origin+u.pathname,APP);assert.equal(u.search,'');return new URLSearchParams(u.hash.slice(1)).get(k);};
  async function begin(p,verifier,subject='same-subject',reject=false,choose=false){
    const res=await call('/auth/'+p+'/start?challenge='+digest(verifier)+(choose?'&choose=1':''));
    assert.equal(res.status,302);const u=new URL(res.headers.get('Location')),code='fixture-code-'+serial;
    assert.equal(u.origin,'https://'+p+'.fixture.invalid');assert.equal(u.searchParams.get('choose'),String(choose));
    const state=u.searchParams.get('state'),cookie=res.headers.get('Set-Cookie');
    assert.match(cookie,/__Host-sc_release_.*; Path=\/; Max-Age=600; Secure; HttpOnly; SameSite=Lax/);
    codes.set(code,{clientId:env['RELEASE_'+p.toUpperCase()+'_CLIENT_ID'],challenge:u.searchParams.get('challenge'),nonce:u.searchParams.get('nonce'),subject,reject});
    return {p,path:'/auth/'+p+'/callback?state='+state+'&code='+code,cookie:cookie.split(';')[0],state,verifier};
  }
  const finish=(tx,path=tx.path,cookie=tx.cookie,settings=env)=>call(path,{headers:{Cookie:cookie}},settings);
  const ticketKey=p=>p==='yandex'?'auth_ticket':'google_ticket';
  const count=async table=>(await db.prepare('SELECT COUNT(*) AS n FROM '+table).first()).n;
  const profile=token=>api('/api/me',{headers:{Authorization:'Bearer '+token}});
  const auth=token=>({Authorization:'Bearer '+token});
  async function login(p,subject,verifier='a'.repeat(64)){
    const tx=await begin(p,verifier,subject),ticket=fragment(await finish(tx),ticketKey(p));
    const r=await exchange(p,ticket,verifier);assert.equal(r.status,200);return await r.json();
  }
  await t.test('host, origin, flags, DB marker, route scope and no test/payment/VK paths',async()=>{
    assert.deepEqual(await(await api('/api/auth/providers')).json(),{yandex:true,google:true});
    assert.deepEqual(await(await api('/api/auth/providers',{}, {...env,RELEASE_YANDEX_ENABLED:'false',RELEASE_GOOGLE_ENABLED:undefined})).json(),{yandex:false,google:false});
    for(const settings of [{...env,RELEASE_ENABLED:undefined},{...env,DB:db},{...env,SANDBOX_DB:db},{...env,RELEASE_DB:undefined}]){
      assert.equal((await api('/api/auth/providers',{},settings)).status,404);
    }
    assert.equal((await call('/api/auth/providers',{headers:{Origin:ORIGIN}},env,'https://star-catcher-api.santacinema.workers.dev')).status,404);
    assert.equal((await call('/api/auth/providers')).status,403);
    assert.equal((await call('/api/save',{headers:{Origin:'https://evil.invalid'}})).status,403);
    for(const p of ['/sandbox/test-progress','/sandbox/orders','/api/auth/vk/exchange','/auth/vk/start','/api/health'])assert.equal((await api(p)).status,404);
    assert.equal((await api('/api/save',{method:'OPTIONS'})).status,204);
    await db.prepare('DELETE FROM release_identity').run();
    assert.equal((await api('/api/auth/providers')).status,404);
    await db.prepare("INSERT INTO release_identity VALUES ('star-catcher-release-preview-v1')").run();
    assert.equal((await call('/auth/yandex/start?challenge=bad')).status,400);
  });
  await t.test('both provider transactions are isolated; duplicate and replay rejected atomically',async()=>{
    for(const p of ['yandex','google']){
      const a=await begin(p,'a'.repeat(64),'shared',false,p==='yandex'),b=await begin(p,'b'.repeat(64));
      const n=providerCalls;
      assert.equal(fragment(await finish(a,a.path,b.cookie),'login_error'),'invalid_state');
      assert.equal(fragment(await finish(a,a.path+'&state='+a.state),'login_error'),'invalid_state');
      const results=await Promise.all([finish(a),finish(a)]);const ticket=results.map(r=>fragment(r,ticketKey(p))).find(Boolean);
      assert.match(ticket,/^[a-f0-9]{64}$/);assert.equal(providerCalls,n+1);
      const users=await count('release_users');
      assert.equal((await exchange(p,ticket,'b'.repeat(64))).status,401);
      assert.equal((await exchange(p==='google'?'yandex':'google',ticket,a.verifier)).status,401);
      assert.equal((await count('release_users')),users);
      const replies=await Promise.all([exchange(p,ticket,a.verifier),exchange(p,ticket,a.verifier)]);
      assert.deepEqual(replies.map(r=>r.status).sort(),[200,401]);const s=await replies.find(r=>r.status===200).json();assert.equal(s.expiresAt,tick+900);
      const first=await(await profile(s.accessToken)).json();const second=await login(p,'shared');
      assert.equal((await(await profile(second.accessToken)).json()).user.id,first.user.id);
    }
    assert.equal(await count('release_users'),2); // Same subject across providers does NOT merge.
  });
  await t.test('malformed callback parameters consume state once without exchanging or leaking data',async()=>{
    for(const p of ['yandex','google']){
      for(const suffix of ['&code=duplicate','&error=access_denied','&error=one&error=two','&iss=https%3A%2F%2Fwrong.invalid']){
        const tx=await begin(p,'a'.repeat(64)),calls=providerCalls,countBefore=await count('release_login_tickets');
        const r=await finish(tx,tx.path+suffix);
        assert.equal(fragment(r,'login_error'),'invalid_callback');
        assert.equal(r.headers.get('Cache-Control'),'no-store');
        assert.equal(r.headers.get('Referrer-Policy'),'no-referrer');
        assert.match(r.headers.get('Set-Cookie'),/Max-Age=0; Secure; HttpOnly; SameSite=Lax/);
        assert.equal(providerCalls,calls);assert.equal(await count('release_login_tickets'),countBefore);
        assert.equal(fragment(await finish(tx),'login_error'),'invalid_state'); // one shot
      }
      const denied=await begin(p,'b'.repeat(64)),n=providerCalls;
      const response=await finish(denied,'/auth/'+p+'/callback?state='+denied.state+'&error=access_denied&error_description=private-fixture');
      assert.equal(fragment(response,'login_error'),'provider_denied');
      assert.ok(!response.headers.get('Location').includes('private-fixture'));
      assert.equal(providerCalls,n);
    }
    const tx=await begin('google','c'.repeat(64));
    const r=await finish(tx,tx.path+'&iss=https%3A%2F%2Faccounts.google.com&scope=openid&authuser=0&prompt=none');
    assert.match(fragment(r,'google_ticket'),/^[a-f0-9]{64}$/); // actual Google metadata allowed
  });
  await t.test('provider rejection, expired state/ticket, credential rotation and disabled provider',async()=>{
    const a=await begin('google','a'.repeat(64),'reject',true);
    assert.equal(fragment(await finish(a),'login_error'),'invalid_provider_proof');
    const old=await begin('yandex','a'.repeat(64),'old');tick+=601;
    assert.equal(fragment(await finish(old),'login_error'),'invalid_state');
    const b=await begin('google','b'.repeat(64),'old-ticket'),ticket=fragment(await finish(b),'google_ticket');
    assert.equal((await exchange('google',ticket,b.verifier,{...env,RELEASE_GOOGLE_ENABLED:'false'})).status,404);
    assert.equal((await exchange('google',ticket,b.verifier,{...env,RELEASE_GOOGLE_CLIENT_ID:'rotated'})).status,401);
    tick+=91;assert.equal((await exchange('google',ticket,b.verifier)).status,401);
    assert.equal(await count('release_users'),2);
  });
  await t.test('client and worker align; independent sessions, CAS and economy rejection',async()=>{
    const makeClient=async(p,subject)=>{
      const stored=new Map(),win={location:{href:APP,assign(u){this.assigned=u;}},sessionStorage:{
        setItem:(k,v)=>stored.set(k,v),getItem:k=>stored.get(k)??null,removeItem:k=>stored.delete(k)},history:{replaceState(_s,_t,path){win.location.href=new URL(path,APP).href;}}};
      const fetchImpl=(url,options)=>api(url.slice(API.length),options);
      const client=createReleaseAccountClient({enabled:true,profile:'preview',win,fetchImpl,now:()=>tick*1000});
      await client.start(p);
      const proof=JSON.parse([...stored.values()][0]);
      const start=new URL(win.location.assigned);assert.equal(start.origin,API);assert.equal(start.searchParams.get('challenge'),digest(proof.verifier));
      const tx=await begin(p,proof.verifier,subject),res=await finish(tx);win.location.href=res.headers.get('Location');
      assert.equal(await client.exchangeFromLocation(),true);assert.equal(stored.size,0);return client;
    };
    const a=await makeClient('google','transfer'),b=await makeClient('google','transfer'),c=await makeClient('yandex','transfer');
    assert.equal(a.account(),b.account());assert.notEqual(c.account(),a.account());
    const source={'star-catcher-best':'777','star-catcher-graphics-v1':'low','star-catcher-galaxy-v1':'{"completed":3,"selectedWorldId":"amethyst-depth"}','star-catcher-credits-v1':'9000'};
    const save=readSafeLocal({getItem:k=>source[k]??null});
    assert.equal((await a.sync().load()).version,0);
    assert.equal((await a.sync().upload(save,0)).version,1);assert.deepEqual((await b.sync().load()).save,save);
    const changed=structuredClone(save);changed.statistics.bestScore=888;
    assert.equal((await b.sync().upload(changed,1)).version,2);
    assert.deepEqual(await a.sync().upload(save,1),{conflict:true,version:2});
    assert.equal((await c.sync().load()).version,0);
    const direct=await login('google','transfer');
    const payload={schemaVersion:1,baseVersion:2,clientSaveId:'fixture',save:{...save,wallet:{credits:999}}};
    assert.equal((await api('/api/save',{method:'PUT',headers:{...auth(direct.accessToken),'Content-Type':'application/json'},body:JSON.stringify(payload)})).status,400);
    assert.deepEqual((await a.sync().load()).save,changed);
    const v2={...changed,schemaVersion:2,statistics:{...changed.statistics,achievements:{unlocked:['first','gold'],crystals:4,gold:5}}};
    assert.equal((await a.sync().upload(v2,2)).version,3);assert.deepEqual((await b.sync().load()).save,v2);
    assert.deepEqual(await a.sync().upload(changed,3),{conflict:true,version:3});
    assert.equal((await c.sync().load()).version,0);
    assert.deepEqual((await b.sync().load()).save,v2);
    await a.logout();assert.equal(a.account(),null);assert.deepEqual((await b.sync().load()).save,v2);
    tick+=900;assert.throws(()=>b.sync());assert.equal((await profile(direct.accessToken)).status,401);
  });
  await t.test('server rechecks session at write time after body stream begins',async()=>{
    const s=await login('yandex','revocation-race'),token=s.accessToken;
    const save=readSafeLocal({getItem:()=>null});
    let controller,started;
    const ready=new Promise(r=>started=r);
    const body=new ReadableStream({start(c){controller=c;},pull(){started();}},{highWaterMark:0});
    const write=api('/api/save',{method:'PUT',duplex:'half',headers:{...auth(token),'Content-Type':'application/json'},body});
    await ready;
    assert.equal((await api('/api/logout',{method:'POST',headers:auth(token)})).status,200);
    controller.enqueue(new TextEncoder().encode(JSON.stringify({schemaVersion:1,clientSaveId:'revoked',baseVersion:0,save})));controller.close();
    assert.equal((await write).status,401);
    const next=await login('yandex','revocation-race');
    assert.equal((await(await api('/api/save',{headers:auth(next.accessToken)})).json()).version,0);
  });
});
