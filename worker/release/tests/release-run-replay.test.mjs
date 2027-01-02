import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {RULESET,TICK_RATE,stageRules,shipRules,freshCarry,createStageReplay,replayStage} from '../../../src/cloud-save/release-run-replay.mjs';
const spec=over=>({ruleset:RULESET,stage:1,seed:123456789,ship:'mint',tier:0,active:{engine:0,collector:0,scanner:0,shield:false,magnet:false},carry:freshCarry(),...over});
const good=new Set(['star','gold','crystal','shield','heart','magnet']);
function play(s){
  const sim=createStageReplay(s),frames=[];
  for(let v=sim.view();v.status==='playing';v=sim.view()){
    // Deterministic synthetic touch steering; not a human/phone playtest.
    const options=v.items.filter(o=>good.has(o.type)&&o.y+o.r>=425&&o.y-o.r<=474).sort((a,b)=>a.type==='star'&&b.type!=='star'?-1:b.type==='star'&&a.type!=='star'?1:b.y-a.y);
    const danger=v.items.filter(o=>o.type==='bomb'&&o.y+o.r>=425&&o.y-o.r<=474);
    let x=options.find(o=>!danger.some(b=>Math.abs(o.x-b.x)<88))?.x;
    if(x===undefined)x=danger.some(o=>o.x<400)?722:0;else x=Math.max(0,Math.min(722,x-39));
    const input=[0,Math.round(x*10),v.cooldown===0?1:0];frames.push(input);sim.frame(input);
  }
  return {frames,result:sim.result()};
}
test('candidate stage parameters match the actual current catalog/progression, not raw duration fields',()=>{
  const context=vm.createContext({window:{}});
  for(const name of ['world-catalog.js','progression.js'])vm.runInContext(readFileSync(new URL('../../../'+name,import.meta.url),'utf8'),context);
  const {STAR_CATCHER_CATALOG:c,STAR_CATCHER_PROGRESSION:p}=context.window;
  assert.equal(c.levels.length,8);
  c.levels.forEach((entry,i)=>{const a=p.getLevelConfig(i+1,entry),b=stageRules(i+1);assert.equal(b.targetStars,a.targetStars);assert.equal(b.durationTicks,a.durationSeconds*TICK_RATE);assert.equal(b.spawnPressure,a.spawnPressure);assert.equal(b.speedBonus,a.speedBonus);});
  assert.equal(shipRules('shadowGhost',3).ability.duration,210);assert.equal(shipRules('starGuardian',3).ability.radius,230);assert.equal(shipRules('supernova',0).damage,1);
});
test('deterministic spawn and collisions produce repeatable rewards; no score or balance is accepted as input',()=>{
  const s=spec(),a=play(s),b=play(s);
  assert.deepEqual(a,b);assert.deepEqual(replayStage(s,a.frames),a.result);
  const r=a.result;
  assert.ok(['completed','time','lives'].includes(r.status));assert.ok(r.reward.credits>0);assert.ok(r.reward.crystals>0);
  assert.equal(r.reward.crystals,r.stats.crystals);assert.ok(r.reward.credits>=r.stats.stars+3*r.stats.crystals+5*r.stats.gold);
  assert.ok(r.ticks<=stageRules(s.stage).durationTicks);assert.equal(r.stageStars,r.stats.stars+r.stats.gold);
  // Same input with another server-issued seed is not the same proof.
  try{assert.notDeepEqual(replayStage(spec({seed:987654321}),a.frames),r);}catch(e){if(e.code==='ERR_ASSERTION')throw e;assert.match(e.message,/incomplete_run|extra_input_after_terminal/);}
  console.log('REPLAY_FIXTURE',JSON.stringify(r));
});
test('authoritative ship capability, shield, scanner and collector change the deterministic simulation',()=>{
  const s=spec({seed:271828182,ship:'starGuardian',tier:3,active:{engine:3,collector:3,scanner:3,shield:true,magnet:true}}),a=play(s);
  assert.deepEqual(replayStage(s,a.frames),a.result);assert.ok(a.result.reward.credits>0);
  const sim=createStageReplay(s);const v=sim.frame([1,0,1]);assert.equal(v.playerX,620*1.15/TICK_RATE);assert.equal(v.cooldown,9*TICK_RATE-1);assert.equal(v.ability,3.5*TICK_RATE-1);assert.ok(v.shield);
  assert.throws(()=>createStageReplay(spec({ship:'astralTitan'})),/invalid_ship/);
  assert.throws(()=>createStageReplay(spec({ship:'mint',tier:3})),/invalid_tier/);
  assert.throws(()=>createStageReplay(spec({active:{engine:999,collector:0,scanner:0,shield:false,magnet:false}})),/invalid_modules/);
});
test('terminal, bounded and input-only proofs reject truncated, forged, oversized and extra frames',()=>{
  const s=spec(),a=play(s);
  assert.throws(()=>replayStage(s,[]),/invalid_frame_count/);assert.throws(()=>replayStage(s,[[0,-1,0]]),/incomplete_run/);
  assert.throws(()=>replayStage(s,[{credits:99999,crystals:999}]),/invalid_input/);
  for(const input of [[2,-1,0],[0,7221,0],[0,-1,2],[0,-1,0,999],[0,NaN,0]])assert.throws(()=>replayStage(s,[input]),/invalid_input/);
  assert.throws(()=>replayStage(s,Array(stageRules(1).durationTicks+1).fill([0,-1,0])),/invalid_frame_count/);
  const extra=[...a.frames,[0,-1,0]];assert.throws(()=>replayStage(s,extra),/extra_input_after_terminal|invalid_frame_count/);
  assert.throws(()=>createStageReplay(spec({seed:0})),/invalid_spec/);
  assert.throws(()=>createStageReplay(spec({carry:{...freshCarry(),elapsedTicks:500}})),/invalid_carry/);
  assert.throws(()=>createStageReplay({...s,reward:999}),/invalid_spec/);
});
test('trusted successful continuation carries time, spawn pressure state and score to next level',()=>{
  const first=play(spec({seed:123456789,ship:'pulse',active:{engine:0,collector:3,scanner:3,shield:true,magnet:true}})).result;
  assert.equal(first.status,'completed');assert.ok(first.carry);assert.equal(first.carry.score,first.score);
  const next=spec({stage:2,seed:918273645,ship:'pulse',carry:first.carry});
  const sim=createStageReplay(next);assert.equal(sim.view().score,first.score);assert.equal(sim.view().playerX,first.carry.playerX);assert.equal(sim.view().credits,0);
  const a=play(next);assert.deepEqual(replayStage(next,a.frames),a.result);assert.ok(a.result.score>=first.score);
});
