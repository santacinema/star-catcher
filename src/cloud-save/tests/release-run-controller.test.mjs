import test from 'node:test';
import assert from 'node:assert/strict';
import {createEarnedWalletController} from '../release-earned-wallet-controller.mjs';
import {RULESET,freshCarry} from '../release-run-replay.mjs';
const A='12345678-1234-4234-8234-123456789abc',B='12345678-1234-4234-8234-123456789def';
const state=(version=0,credits=0,crystals=0)=>({version,wallet:{credits,crystals},owned:['mint'],selected:'mint',upgrades:{shadowGhost:0,starGuardian:0},modules:{shield:0,magnet:0,engine:0,collector:0,scanner:0,stabilizer:0,chronometer:0,navGuide:0},runs:{engine:0,collector:0,scanner:0}});
const progress=(completed=0)=>({completed,bestScore:completed?32:0,achievements:{unlocked:completed?['first','clean','combo']:[],crystals:completed,gold:0}});
const issued=(id,stage=1)=>({id,issuedAt:100,expiresAt:400,spec:{ruleset:RULESET,stage,seed:123456789,ship:'mint',tier:0,active:{engine:0,collector:0,scanner:0,shield:false,magnet:false},carry:freshCarry()}});
function fixture(){
  let account=A,cloud={state:state(),progress:progress()},display=null,serial=0,mode=null,failStart=false,failFinish=false,failRead=false;
  const starts=[],finishes=[];let startFn=null,finishFn=null;
  const bridge={setAccount(a){mode=a;display=null;},clearEarned(){display=null;},applyEarned(s){display={state:structuredClone(s),progress:display?.progress??null};},applyVerifiedProfile(p){display=structuredClone(p);}};
  const client={account:()=>account,economy(){return {loadProfile:async()=>{if(failRead){failRead=false;throw Error('offline');}return structuredClone(cloud);},issueRun:async i=>{
    starts.push(structuredClone(i));if(startFn)return startFn(i);const replayed=cloud.state.version===1;cloud.state=state(1);
    if(failStart){failStart=false;throw Error('lost start response');}
    return {state:state(1),effect:issued(i.id,i.stage),replayed};
  },finishRun:async p=>{
    finishes.push(structuredClone(p));if(finishFn)return finishFn(p);const replayed=cloud.state.version===2;cloud={state:state(2,15,1),progress:progress(1)};
    if(failFinish){failFinish=false;throw Error('lost finish response');}
    return {state:state(2,15,1),effect:{result:{status:'completed',stage:1,reward:{credits:15,crystals:1}}},replayed};
  },execute:async()=>{throw Error('unexpected shop command');}};}};
  const ctl=createEarnedWalletController({client,bridge,replayRuns:true,newId:()=> 'run-'+(++serial)});
  return {ctl,starts,finishes,display:()=>display,mode:()=>mode,failStart:()=>failStart=true,failFinish:()=>failFinish=true,failRead:()=>failRead=true,overrideStart:f=>startFn=f,overrideFinish:f=>finishFn=f,switchTo:(a)=>{account=a;cloud={state:state(),progress:progress()};}};
}
test('retries reuse exact issuance and proof; confirmed profile is visible only after server read',async()=>{
  const f=fixture(),c=f.ctl;await c.refresh();assert.equal(c.state().canShop,true);
  f.failStart();await assert.rejects(c.startRun(1),/lost start/);assert.equal(c.state().startUncertain,true);assert.equal(f.display(),null);
  await assert.rejects(c.startRun(2),/retry-original-start/);await assert.rejects(c.execute({action:'buy_ship',ship:'gold'}),/wallet-unavailable/);
  const a=await c.startRun(1);assert.equal(a.replayed,true);assert.deepEqual(f.starts[0],f.starts[1]);assert.equal(c.state().canShop,false);
  const proof={id:a.run.id,frames:[[0,0,0]]};f.failFinish();
  await assert.rejects(c.finishRun(proof),/lost finish/);assert.equal(c.state().finishUncertain,true);assert.equal(f.display(),null);
  await assert.rejects(c.finishRun({id:proof.id,frames:[[1,0,0]]}),/retry-original-proof/);
  f.failRead();await assert.rejects(c.finishRun(),/offline/);assert.equal(c.state().finishUncertain,true);
  const done=await c.finishRun();assert.equal(done.replayed,true);assert.deepEqual(f.finishes,[proof,proof,proof]);
  assert.deepEqual(f.display(),{state:state(2,15,1),progress:progress(1)});assert.equal(c.state().run,null);assert.equal(c.state().canShop,true);
});
test('late start/finish responses are rejected after account switch, and retry memory is cleared',async()=>{
  const f=fixture(),c=f.ctl;await c.refresh();let complete;
  f.overrideStart(i=>new Promise(r=>complete=()=>r({state:state(1),effect:issued(i.id),replayed:false})));
  const late=c.startRun(1);f.switchTo(B);c.observe();await c.refresh();complete();
  await assert.rejects(late,/session-changed/);assert.equal(f.mode(),B);assert.equal(c.state().run,null);assert.deepEqual(f.display(),{state:state(),progress:progress()});
  f.overrideStart(null);const a=await c.startRun(1);let finish;
  f.overrideFinish(()=>new Promise(r=>finish=()=>r({state:state(2,15,1),effect:{result:{status:'completed'}},replayed:false})));
  const finishing=c.finishRun({id:a.run.id,frames:[[0,0,0]]});f.switchTo(null);c.observe();finish();
  await assert.rejects(finishing,/session-changed/);assert.equal(f.display(),null);assert.equal(c.state().run,null);assert.equal(c.state().finishUncertain,false);
});
test('terminal expiry unlocks refresh, but too-fast denial retains exact retry proof',async()=>{
  const f=fixture(),c=f.ctl;await c.refresh();const a=await c.startRun(1);
  f.overrideFinish(async()=>({denied:'run_too_fast'}));const proof={id:a.run.id,frames:[[0,0,0]]};
  assert.deepEqual(await c.finishRun(proof),{denied:'run_too_fast'});assert.equal(c.state().finishUncertain,true);
  f.overrideFinish(async()=>({denied:'run_expired'}));assert.deepEqual(await c.finishRun(),{denied:'run_expired'});assert.equal(c.state().run,null);assert.equal(c.state().finishUncertain,false);
  await c.refresh();assert.equal(c.state().canShop,true);
});