import test from 'node:test';
import assert from 'node:assert/strict';
import {createEarnedEconomyClient,validateEarnedState} from '../release-earned-economy-client.mjs';
import {createEarnedWalletController} from '../release-earned-wallet-controller.mjs';
import {createReleaseAccountClient} from '../release-account-client.mjs';
import {RELEASE_PROFILES} from '../release-profiles.mjs';
const A='12345678-1234-4234-8234-123456789abc',B='12345678-1234-4234-8234-123456789def';
const buy={action:'buy_ship',ship:'gold'};
const snapshot=(version=2,credits=200,owned=['mint'])=>({version,wallet:{credits,crystals:10},owned,selected:owned.at(-1),upgrades:{shadowGhost:0,starGuardian:0},modules:{shield:0,magnet:0,engine:0,collector:0,scanner:0,stabilizer:0,chronometer:0,navGuide:0},runs:{engine:0,collector:0,scanner:0}});
test('client validates wallet inventory and only sends explicit server-priced commands',async()=>{
  const calls=[];let respond=()=>Response.json({ok:true,state:snapshot()});
  const e=createEarnedEconomyClient({request:async(p,o)=>{calls.push([p,o]);return respond();},newId:()=> 'command-1'});
  assert.deepEqual(await e.load(),snapshot());
  respond=()=>Response.json({version:3,replayed:false,state:snapshot(3,170,['mint','gold'])});
  assert.equal((await e.execute(buy,2)).state.wallet.credits,170);
  assert.deepEqual(JSON.parse(calls.at(-1)[1].body),{id:'command-1',baseVersion:2,...buy});
  for(const a of [{...buy,price:0},{...buy,accountId:B},{action:'grant',credits:9000},{action:'buy_ship',ship:'astralTitan'},{action:'buy_module',module:'engine',quantity:1}])await assert.rejects(e.execute(a,2));
  assert.equal(calls.length,2);
  for(const s of [{...snapshot(),owned:['mint','astralTitan']},{...snapshot(),wallet:{credits:-1,crystals:0}},{...snapshot(),runs:{engine:5,collector:0,scanner:0}}])assert.throws(()=>validateEarnedState(s));
  respond=()=>Response.json({version:4,replayed:true,appliedVersion:3,state:snapshot(4,140,['mint','gold'])});
  assert.equal((await e.execute(buy,2)).state.version,4);
  respond=()=>Response.json({version:3,replayed:false,state:snapshot(2)});await assert.rejects(e.execute(buy,2));
  respond=()=>Response.json({conflict:true,version:4},{status:409});assert.deepEqual(await e.execute(buy,2),{conflict:true,version:4});
  respond=()=>Response.json({error:'insufficient_funds'},{status:409});assert.deepEqual(await e.execute(buy,2),{denied:'insufficient_funds'});
});
function fixture(){
  let account=A,cloud=snapshot(),display=null,mode=null,execute=async()=>({state:snapshot(3,170,['mint','gold'])});const writes=[];
  const guest={credits:37,crystals:2};const original=structuredClone(guest);
  const bridge={setAccount(a){mode=a;display=null;},clearEarned(){display=null;},applyEarned(s){display=structuredClone(s);}};
  const client={account:()=>account,economy(){return {load:async()=>structuredClone(cloud),execute:async(...a)=>{writes.push(a);return execute(...a);}};}};
  const ctl=createEarnedWalletController({client,bridge,newId:()=> 'command-1'});
  return {ctl,writes,guest,original,display:()=>display,mode:()=>mode,switch:a=>account=a,cloud:s=>cloud=s,command:f=>execute=f};
}
test('wallet changes only on authenticated response; conflict, network uncertainty and second click block writes',async()=>{
  const f=fixture();assert.equal(f.ctl.state().ready,false);await assert.rejects(f.ctl.execute(buy),/unavailable/);
  assert.equal((await f.ctl.refresh()).ready,true);
  let release;f.command(()=>new Promise(r=>release=r));
  const pending=f.ctl.execute(buy);assert.equal(f.display().wallet.credits,200);
  await assert.rejects(f.ctl.execute(buy),/unavailable/);release({state:snapshot(3,170,['mint','gold'])});await pending;
  assert.equal(f.display().wallet.credits,170);assert.equal(f.writes.length,1);
  f.command(async()=>({conflict:true,version:4}));assert.deepEqual(await f.ctl.execute({action:'select_ship',ship:'mint'}),{conflict:true,version:4});
  assert.equal(f.display(),null);await assert.rejects(f.ctl.execute(buy));assert.equal(f.writes.length,2);
  f.cloud(snapshot(4,170,['mint','gold']));await f.ctl.refresh();f.command(async()=>{throw Error('offline');});
  await assert.rejects(f.ctl.execute(buy),/offline/);assert.equal(f.ctl.state().status,'write-uncertain');await assert.rejects(f.ctl.execute(buy));assert.equal(f.writes.length,3);
  assert.deepEqual(f.guest,f.original);
});
test('late wallet response cannot affect another account or guest state',async()=>{
  const f=fixture();await f.ctl.refresh();let release;f.command(()=>new Promise(r=>release=r));const pending=f.ctl.execute(buy);
  f.switch(B);f.ctl.observe();assert.equal(f.display(),null);f.cloud(snapshot(0,0));await f.ctl.refresh();
  release({state:snapshot(3,170,['mint','gold'])});await assert.rejects(pending,/session-changed/);
  assert.equal(f.display().wallet.credits,0);assert.equal(f.mode(),B);
  f.switch(null);assert.equal(f.ctl.state().snapshot,null);assert.equal(f.mode(),null);assert.deepEqual(f.guest,f.original);
});
test('account client exposes economy only by explicit preview capability, never public profile or stale session',async()=>{
  const NOW=1700000000000,token='a'.repeat(64),ticket='b'.repeat(64),verifier='c'.repeat(64);
  async function login(profile,earnedEconomy,earnedReplay=false){
    const {app:APP,api:API}=RELEASE_PROFILES[profile];const store=new Map();let id=A,delayed=null;
    const win={location:{href:APP},sessionStorage:{setItem:(k,v)=>store.set(k,v),getItem:k=>store.get(k)??null,removeItem:k=>store.delete(k)},history:{replaceState(_s,_t,p){win.location.href=new URL(p,APP).href;}}};
    const callback=()=>{store.set('star-catcher-release-oauth-proof-v1'+(profile==='preview'?'-preview':''),JSON.stringify({provider:'google',createdAt:NOW,verifier}));win.location.href=APP+'#google_ticket='+ticket;};
    const calls=[];const fetchImpl=async(url,o)=>{calls.push([url,o]);assert.ok(url.startsWith(API));if(url.endsWith('/exchange'))return Response.json({ok:true,tokenType:'Bearer',accessToken:token,expiresAt:NOW/1000+900});if(url.endsWith('/api/me'))return Response.json({ok:true,user:{id}});if(url.endsWith('/api/logout'))return Response.json({ok:true});if(url.endsWith('/api/earned-economy'))return delayed?delayed():Response.json({ok:true,state:snapshot()});if(url.endsWith('/api/earned-economy/profile'))return delayed?delayed():Response.json({ok:true,state:snapshot(),progress:{completed:1,bestScore:32,achievements:{unlocked:['first'],crystals:1,gold:0}}});throw Error('unexpected route');};
    const client=createReleaseAccountClient({enabled:true,profile,earnedEconomy,earnedReplay,win,fetchImpl,now:()=>NOW});callback();await client.exchangeFromLocation();
    return {client,calls,store,callback,switch:a=>id=a,delay:f=>delayed=f};
  }
  for(const [profile,flag] of [['production',true],['preview',false]]){const f=await login(profile,flag);assert.throws(()=>f.client.economy(),/disabled/);assert.equal(f.calls.length,2);}
  const f=await login('preview',true);const scoped=f.client.economy();await assert.rejects(scoped.loadProfile(),/disabled/);await assert.rejects(scoped.issueRun({id:'disabled',baseVersion:0,stage:1,previousRunId:null}),/disabled/);assert.deepEqual(await scoped.load(),snapshot());assert.equal(f.calls.at(-1)[1].headers.get('Authorization'),'Bearer '+token);assert.equal(f.store.size,0);
  let release,started;const ready=new Promise(r=>started=r);f.delay(()=>({ok:true,status:200,json(){started();return new Promise(r=>release=r);}}));
  const pending=scoped.load();await ready;await f.client.logout();f.switch(B);f.callback();await f.client.exchangeFromLocation();
  release({ok:true,state:snapshot()});await assert.rejects(pending,/superseded/);assert.equal(f.client.account(),B);await assert.rejects(scoped.load(),/superseded/);
  const r=await login('preview',true,true),runScope=r.client.economy();assert.equal((await runScope.loadProfile()).progress.completed,1);
  let resolveProfile,profileStarted;const readStarted=new Promise(ok=>profileStarted=ok);r.delay(()=>({ok:true,status:200,json(){profileStarted();return new Promise(ok=>resolveProfile=ok);}}));
  const late=runScope.loadProfile();await readStarted;await r.client.logout();r.switch(B);r.callback();await r.client.exchangeFromLocation();
  resolveProfile({ok:true,state:snapshot(),progress:{completed:1,bestScore:32,achievements:{unlocked:['first'],crystals:1,gold:0}}});await assert.rejects(late,/superseded/);await assert.rejects(runScope.issueRun({id:'stale',baseVersion:2,stage:1,previousRunId:null}),/superseded/);assert.equal(r.client.account(),B);
});
