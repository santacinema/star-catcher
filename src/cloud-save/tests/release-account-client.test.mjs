import test from 'node:test';
import assert from 'node:assert/strict';
import {createReleaseAccountClient} from '../release-account-client.mjs';
import {readSafeLocal} from '../safe-sync.mjs';

const APP='https://santacinema.github.io/star-catcher/';
const API='https://star-catcher-api.santacinema.workers.dev';
const PROOF='star-catcher-release-oauth-proof-v1';
const NOW=1700000000000;
const A='12345678-1234-1234-1234-123456789abc';
const B='87654321-4321-4321-4321-cba987654321';
const TOKEN='a'.repeat(64),TICKET='b'.repeat(64),VERIFIER='c'.repeat(64);

function fixture({enabled=true,href=APP}={}){
  const stored=new Map(),calls=[];
  let time=NOW,profile=A,saveResponse,tokenResponse={},exchangeStatus=200,logoutStatus=200;
  const win={
    location:{href,assign(url){this.assigned=url;}},
    sessionStorage:{setItem:(k,v)=>stored.set(k,v),getItem:k=>stored.get(k)??null,removeItem:k=>stored.delete(k)},
    history:{replaceState(_state,_title,path){win.location.href=new URL(path,APP).href;}}
  };
  const fetchImpl=async(url,opt)=>{
    calls.push({url,opt});
    assert.equal(opt.credentials,'omit');assert.equal(opt.redirect,'error');assert.equal(opt.cache,'no-store');
    if(url.endsWith('/api/auth/providers'))return Response.json({yandex:true,google:true,vk:true});
    if(url.endsWith('/exchange'))return Response.json({ok:true,tokenType:'Bearer',accessToken:TOKEN,expiresAt:NOW/1000+900,...tokenResponse},{status:exchangeStatus});
    if(url.endsWith('/api/me'))return Response.json({ok:true,user:{id:profile}});
    if(url.endsWith('/api/logout'))return Response.json({ok:logoutStatus===200},{status:logoutStatus});
    if(url.endsWith('/api/save'))return saveResponse?await saveResponse(opt):Response.json({ok:true,save:null,version:0});
    throw Error('Unexpected route: '+url);
  };
  const client=createReleaseAccountClient({enabled,win,fetchImpl,now:()=>time});
  function callback(provider='yandex',fragment,proof={provider,verifier:VERIFIER,createdAt:NOW}){
    if(proof)stored.set(PROOF,JSON.stringify(proof));
    win.location.href=APP+'#'+(fragment??(provider==='yandex'?'auth_ticket=':'google_ticket=')+TICKET);
  }
  return {client,win,stored,calls,callback,advance:ms=>time+=ms,profile:id=>profile=id,
    tokenResponse:value=>tokenResponse=value,saveResponse:fn=>saveResponse=fn,exchangeStatus:s=>exchangeStatus=s,logoutStatus:s=>logoutStatus=s};
}

test('disabled by default, wrong origin and wrong path fail without network or storage writes',async()=>{
  for(const opts of [{enabled:false},{href:'https://fake.example/star-catcher/'},{href:'https://santacinema.github.io/other/'}]){
    const f=fixture(opts);
    await assert.rejects(f.client.providerAvailability());
    await assert.rejects(f.client.start('google'));
    await assert.rejects(f.client.exchangeFromLocation());
    assert.equal(f.calls.length,0);assert.equal(f.stored.size,0);
  }
  const f=fixture();const defaultClient=createReleaseAccountClient({win:f.win,fetchImpl:()=>assert.fail('network')});
  await assert.rejects(defaultClient.providerAvailability(),/disabled/);
});

test('only Yandex and Google are exposed; starts use a fresh bound challenge',async()=>{
  const f=fixture();
  assert.deepEqual(await f.client.providerAvailability(),{yandex:true,google:true});
  await assert.rejects(f.client.start('vk'));
  await f.client.start('yandex',{choose:true});
  const proof=JSON.parse(f.stored.get(PROOF));
  const challenge=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(proof.verifier))).toString('hex');
  assert.equal(f.win.location.assigned,API+'/auth/yandex/start?challenge='+challenge+'&choose=1');
  assert.equal(proof.provider,'yandex');
  await assert.rejects(f.client.start('google'),/finish/);
  await f.client.logout();assert.equal(f.stored.size,0);
  await f.client.start('google');
  assert.notEqual(JSON.parse(f.stored.get(PROOF)).verifier,proof.verifier);
  assert.match(f.win.location.assigned,/\/auth\/google\/start\?challenge=[a-f0-9]{64}$/);
});

for(const provider of ['yandex','google'])test(provider+' exchange consumes proof and fragment, never persists token',async()=>{
  const f=fixture();f.callback(provider);
  assert.equal(await f.client.exchangeFromLocation(),true);
  assert.equal(f.client.account(),A);
  assert.equal(f.win.location.href,APP);assert.equal(f.stored.size,0);
  assert.deepEqual(JSON.parse(f.calls[0].opt.body),{ticket:TICKET,verifier:VERIFIER});
  assert.equal(f.calls[0].url,API+(provider==='google'?'/api/auth/google/exchange':'/api/auth/exchange'));
  assert.equal(f.calls[1].opt.headers.Authorization,'Bearer '+TOKEN);
  await assert.rejects(f.client.start('google'),/Log out/);
  assert.equal(await f.client.exchangeFromLocation(),false);
  f.callback(provider,undefined,null);
  await assert.rejects(f.client.exchangeFromLocation(),/proof/);
  assert.equal(f.calls.length,2);
});

test('mixed, duplicate, query-string, cancelled, mismatched and expired tickets fail closed',async()=>{
  for(const [fragment,proof] of [
    ['auth_ticket='+TICKET+'&google_ticket='+TICKET,undefined],
    ['auth_ticket='+TICKET+'&auth_ticket='+TICKET,undefined],
    ['login_error=denied',undefined],
    ['auth_ticket='+TICKET,{provider:'google',verifier:VERIFIER,createdAt:NOW}],
    ['auth_ticket='+TICKET,{provider:'yandex',verifier:VERIFIER,createdAt:NOW-600000}],
    ['auth_ticket='+TICKET,null],
    ['auth_ticket=bad',undefined]
  ]){
    const f=fixture();f.callback('yandex',fragment,proof);
    await assert.rejects(f.client.exchangeFromLocation());
    assert.equal(f.win.location.href,APP);assert.equal(f.calls.length,0);assert.equal(f.stored.size,0);
  }
  const f=fixture();f.callback();f.win.location.href=APP+'?auth_ticket='+TICKET;
  await assert.rejects(f.client.exchangeFromLocation());assert.equal(f.win.location.href,APP);assert.equal(f.calls.length,0);
});

test('invalid exchange or invalid profile cannot establish a session',async()=>{
  for(const data of [{expiresAt:NOW/1000},{expiresAt:NOW/1000+901},{tokenType:'Other'},{accessToken:'bad'}]){
    const f=fixture();f.callback();f.tokenResponse(data);
    await assert.rejects(f.client.exchangeFromLocation());assert.equal(f.client.account(),null);
    assert.throws(()=>f.client.sync());
  }
  const f=fixture();f.callback();f.profile('remote-preview-a');
  await assert.rejects(f.client.exchangeFromLocation());assert.equal(f.client.account(),null);
  const g=fixture();g.callback();g.exchangeStatus(403);await assert.rejects(g.client.exchangeFromLocation());assert.equal(g.client.account(),null);
});

test('safe scoped sync reads, uploads narrow projection, and stops on version conflict',async()=>{
  const f=fixture();f.callback();await f.client.exchangeFromLocation();
  const sync=f.client.sync();assert.equal(sync.account,A);
  assert.deepEqual(await sync.load(),{save:null,version:0,updatedAt:undefined});
  const save=readSafeLocal({getItem:()=>null});
  f.saveResponse(opt=>{
    const body=JSON.parse(opt.body);assert.deepEqual(body.save,save);
    return Response.json({ok:true,version:1,clientSaveId:body.clientSaveId});
  });
  assert.equal((await sync.upload(save,0)).version,1);
  f.saveResponse(()=>Response.json({code:'SAVE_VERSION_CONFLICT',version:2},{status:409}));
  assert.deepEqual(await sync.upload(save,1),{conflict:true,version:2});
  const n=f.calls.length;await assert.rejects(sync.upload({...save,wallet:{credits:1000}},1));assert.equal(f.calls.length,n);
});

test('expired and revoked sessions prohibit further requests',async()=>{
  const f=fixture();f.callback();await f.client.exchangeFromLocation();
  const sync=f.client.sync();f.advance(900000);
  await assert.rejects(sync.load(),/Active account|superseded/);assert.equal(f.client.account(),null);assert.equal(f.calls.length,2);
  const g=fixture();g.callback();await g.client.exchangeFromLocation();
  const s=g.client.sync();g.saveResponse(()=>Response.json({}, {status:401}));
  await assert.rejects(s.load(),/expired/);assert.equal(g.client.account(),null);
  const n=g.calls.length;await assert.rejects(s.load());assert.equal(g.calls.length,n);
});

test('old account scope and delayed JSON result cannot cross account switch',async()=>{
  const f=fixture();f.callback();await f.client.exchangeFromLocation();
  const old=f.client.sync();let release,started;
  const ready=new Promise(r=>started=r);
  f.saveResponse(()=>({ok:true,status:200,json(){started();return new Promise(r=>release=r);}}));
  const delayed=old.load();await ready;
  await f.client.logout();f.profile(B);f.callback('google');await f.client.exchangeFromLocation();
  release({ok:true,save:null,version:0});
  await assert.rejects(delayed,/superseded/);
  const n=f.calls.length;
  await assert.rejects(old.load(),/superseded/);assert.equal(f.calls.length,n);
  f.saveResponse(null);assert.equal(f.client.sync().account,B);assert.equal((await f.client.sync().load()).version,0);
});

test('logout clears memory even if server rejects or is unavailable',async()=>{
  const f=fixture();f.callback();await f.client.exchangeFromLocation();
  f.logoutStatus(503);const old=f.client.sync();
  await assert.rejects(f.client.logout(),/Server logout failed/);assert.equal(f.client.account(),null);
  const n=f.calls.length;await assert.rejects(old.load());assert.equal(f.calls.length,n);
});
