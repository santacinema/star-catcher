import test from 'node:test';
import assert from 'node:assert/strict';
import {RULESET,freshCarry,replayStage} from '../release-run-replay.mjs';
import {createRunRecorder} from '../release-run-recorder.mjs';
const spec=()=>({ruleset:RULESET,stage:1,seed:123456789,ship:'mint',tier:0,active:{engine:0,collector:0,scanner:0,shield:false,magnet:false},carry:freshCarry()});
const issued=()=>({id:'test-run',spec:spec()});
test('recorder maps logical canvas, keyboard and one-shot input; no unfinished proof',()=>{
  const rec=createRunRecorder(issued());
  rec.pointer(300,{left:100,width:400});assert.equal(rec.step().playerX,361);
  rec.keys({left:false,right:true});assert.ok(rec.step().playerX>361);
  rec.keys({left:true,right:true});const prior=rec.view().playerX;assert.equal(rec.step().playerX,prior);
  assert.throws(()=>rec.pointer(3,{left:0,width:0}),/invalid_pointer/);
  assert.throws(()=>rec.keys({left:1,right:false}),/invalid_direction/);
  assert.throws(()=>rec.proof(),/incomplete_run/);
});
test('fixed-tick clock clamps gaps and clears inputs during pause',()=>{
  const rec=createRunRecorder(issued());rec.advance(100);assert.equal(rec.advance(10000).tick,2);
  assert.throws(()=>rec.advance(9999),/non_monotonic_frame_time/);
  rec.keys({left:false,right:true});rec.activate();rec.pause();
  const prior=rec.view();assert.deepEqual(rec.advance(50000),prior);assert.deepEqual(rec.step(),prior);
  rec.resume();assert.deepEqual(rec.advance(50000),prior);assert.equal(rec.advance(50020).playerX,prior.playerX);
});
test('synthetic input-only recorder proof replays exactly and cannot mutate recorded frames',()=>{
  const i=issued(),rec=createRunRecorder(i);i.id='changed';i.spec.seed=999;
  for(let v=rec.view();v.status==='playing';v=rec.view()){
    const good=v.items.filter(o=>o.type!=='bomb'&&o.y+o.r>=425&&o.y-o.r<=474).sort((a,b)=>a.type==='star'&&b.type!=='star'?-1:b.type==='star'&&a.type!=='star'?1:b.y-a.y);
    const bombs=v.items.filter(o=>o.type==='bomb'&&o.y+o.r>=425&&o.y-o.r<=474);
    const x=good.find(o=>!bombs.some(b=>Math.abs(o.x-b.x)<88))?.x;
    rec.pointer(x===undefined?(bombs.some(o=>o.x<400)?761:39):x,{left:0,width:800});if(v.cooldown===0)rec.activate();rec.step();
  }
  const proof=rec.proof();assert.deepEqual(Object.keys(proof).sort(),['frames','id']);assert.equal(proof.id,'test-run');
  const r=replayStage(spec(),proof.frames);assert.equal(r.status,'completed');assert.deepEqual(r.reward,{credits:15,crystals:1});assert.equal(r.ticks,972);
  proof.frames[0][0]=42;assert.notEqual(rec.proof().frames[0][0],42);
});
