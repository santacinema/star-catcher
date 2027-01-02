import test from 'node:test';
import assert from 'node:assert/strict';
import {createEarnedEconomyCandidate} from '../release-earned-economy.mjs';
const A='12345678-1234-4234-8234-123456789abc',B='12345678-1234-4234-8234-123456789def';
function fund(e,account=A,credits=1000,crystals=1000,runId='initial'){e.beginVerifiedRun(account,{runId,baseVersion:e.read(account).version});e.finishVerifiedRun(account,{runId,credits,crystals});}
function apply(e,action,fields,id=action,account=A,baseVersion=e.read(account).version){return e.apply(account,{id,baseVersion,action,...fields});}
test('separate account state, no accepted client grants or premium ownership',()=>{
  const e=createEarnedEconomyCandidate();fund(e);
  assert.deepEqual(e.read(B).wallet,{credits:0,crystals:0});
  assert.throws(()=>apply(e,'grant',{credits:999999}),/invalid_action/);
  assert.throws(()=>apply(e,'buy_ship',{ship:'gold',price:0}),/invalid_command/);
  assert.throws(()=>apply(e,'buy_ship',{ship:'gold',accountId:B}),/invalid_command/);
  assert.throws(()=>apply(e,'buy_ship',{ship:'astralTitan'}),/ship_unavailable/);
  assert.throws(()=>apply(e,'select_ship',{ship:'astralTitan'}),/ship_unavailable/);
  assert.throws(()=>apply(e,'buy_ship',{ship:'gold'},17),/invalid_command/);
  assert.equal(e.read(A).wallet.credits,1000);assert.deepEqual(e.read(A).owned,['mint']);
});
test('catalog prices identical to game; special upgrade tiers cost crystals only',()=>{
  const e=createEarnedEconomyCandidate();fund(e);
  apply(e,'buy_ship',{ship:'gold'},'g');assert.equal(e.read(A).wallet.credits,970);
  apply(e,'buy_ship',{ship:'shadowGhost'},'sg');assert.equal(e.read(A).wallet.crystals,925);
  for(const [i,left]of [[1,775],[2,525],[3,125]]){apply(e,'upgrade_ship',{ship:'shadowGhost'},'u'+i);assert.equal(e.read(A).wallet.crystals,left);}
  assert.throws(()=>apply(e,'upgrade_ship',{ship:'shadowGhost'},'u4'),/max_tier/);
  assert.throws(()=>apply(e,'upgrade_ship',{ship:'starGuardian'},'not-owned'),/ship_unavailable/);
  assert.equal(e.read(A).selected,'shadowGhost');apply(e,'select_ship',{ship:'mint'},'select');assert.equal(e.read(A).selected,'mint');
});
test('CAS and idempotency protect against replay, changed request, stale spend and double ownership',()=>{
  const e=createEarnedEconomyCandidate();fund(e,A,90,0);
  const c={id:'first',baseVersion:2,action:'buy_ship',ship:'gold'};
  const r=e.apply(A,c);assert.equal(r.version,3);assert.equal(e.apply(A,c).replayed,true);assert.equal(e.read(A).wallet.credits,60);
  assert.throws(()=>e.apply(A,{...c,ship:'nebula'}),/operation_id_reused/);
  assert.deepEqual(apply(e,'buy_ship',{ship:'nebula'},'stale',A,2),{conflict:true,version:3});
  apply(e,'buy_ship',{ship:'nebula'},'new');assert.equal(e.read(A).wallet.credits,0);
  assert.throws(()=>apply(e,'buy_ship',{ship:'gold'},'again'),/ship_unavailable/);
  assert.throws(()=>apply(e,'buy_ship',{ship:'phantom'},'no-funds'),/insufficient_funds/);
  assert.deepEqual(e.read(A).owned,['mint','gold','nebula']);assert.equal(e.read(A).version,4);
  const replay=e.apply(A,c);assert.equal(replay.version,4);assert.equal(replay.appliedVersion,3);
  assert.equal(e.read(B).version,0);
});
test('module prices, capacity, permanent and temporary consumption on a single issued run',()=>{
  const e=createEarnedEconomyCandidate();fund(e,A,3000,0);
  apply(e,'buy_module',{module:'engine',quantity:5},'engine');assert.equal(e.read(A).wallet.credits,2965);
  apply(e,'buy_module',{module:'engine',quantity:10},'engine2');assert.equal(e.read(A).wallet.credits,2855);
  apply(e,'buy_module',{module:'shield',quantity:5},'shield');assert.equal(e.read(A).wallet.credits,2730);
  apply(e,'buy_module',{module:'navGuide'},'nav');assert.equal(e.read(A).wallet.credits,2610);
  const start={runId:'new-run',baseVersion:e.read(A).version};const first=e.beginVerifiedRun(A,start);assert.deepEqual(first.effect,{engine:2,collector:0,scanner:0,shield:true,magnet:false});
  assert.equal(e.beginVerifiedRun(A,start).replayed,true);assert.equal(e.read(A).runs.engine,14);assert.equal(e.read(A).modules.shield,4);assert.equal(e.read(A).modules.navGuide,1);
  assert.throws(()=>apply(e,'buy_module',{module:'engine',quantity:1},'bad'),/invalid_command/);
  apply(e,'buy_module',{module:'engine',quantity:10},'more');assert.throws(()=>apply(e,'buy_module',{module:'engine',quantity:10},'overflow'),/capacity/);
});
test('only an internally issued run can finish; old and foreign replay cannot mint duplicate funds',()=>{
  const e=createEarnedEconomyCandidate();
  assert.throws(()=>e.finishVerifiedRun(A,{runId:'missing',credits:1,crystals:1}),/unknown_run/);
  e.beginVerifiedRun(A,{runId:'run',baseVersion:0});
  assert.throws(()=>e.finishVerifiedRun(B,{runId:'run',credits:1,crystals:1}),/unknown_run/);
  const grant={runId:'run',credits:10,crystals:2};e.finishVerifiedRun(A,grant);assert.equal(e.finishVerifiedRun(A,grant).replayed,true);
  assert.throws(()=>e.finishVerifiedRun(A,{...grant,credits:11}),/operation_id_reused/);assert.deepEqual(e.read(A).wallet,{credits:10,crystals:2});
  e.beginVerifiedRun(A,{runId:'overflow',baseVersion:e.read(A).version});
  assert.throws(()=>e.finishVerifiedRun(A,{runId:'overflow',credits:Number.MAX_SAFE_INTEGER,crystals:0}),/balance_overflow/);
  const external=e.read(A);external.wallet.credits=0;assert.equal(e.read(A).wallet.credits,10);
});
