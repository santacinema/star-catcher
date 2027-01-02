import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Miniflare} from 'miniflare';
import {createEarnedEconomyD1Candidate} from '../release-earned-economy-d1.mjs';
import {TICK_RATE,createStageReplay} from '../../../src/cloud-save/release-run-replay.mjs';
const A='12345678-1234-4234-8234-123456789abc',B='12345678-1234-4234-8234-123456789def';
const hash=v=>createHash('sha256').update(v).digest('hex');
function pilot(spec){
  const sim=createStageReplay(spec),frames=[];
  for(let v=sim.view();v.status==='playing';v=sim.view()){
    const good=v.items.filter(o=>o.type!=='bomb'&&o.y+o.r>=425&&o.y-o.r<=474).sort((a,b)=>a.type==='star'&&b.type!=='star'?-1:b.type==='star'&&a.type!=='star'?1:b.y-a.y);
    const bombs=v.items.filter(o=>o.type==='bomb'&&o.y+o.r>=425&&o.y-o.r<=474);
    let x=good.find(o=>!bombs.some(b=>Math.abs(o.x-b.x)<88))?.x;
    x=x===undefined?(bombs.some(o=>o.x<400)?722:0):Math.max(0,Math.min(722,x-39));
    const input=[0,Math.round(x*10),v.cooldown===0?1:0];frames.push(input);sim.frame(input);
  }return {frames,result:sim.result()};
}
test('server-issued replay earns exact rewards once, persists them, gates stages and purchases, no client balance',async t=>{
  const mf=new Miniflare({host:'127.0.0.1',port:0,telemetry:{enabled:false},enableDevRegistry:false,
    workers:[{config:{name:'replay-disposable',compatibilityDate:'2025-12-01',manifest:{mainModule:'test.mjs',modules:{'test.mjs':{type:'esm',contents:'export default {fetch(){return new Response("test-only")}}'} }},env:{DB:{type:'d1',id:'replay-disposable'}}}}]});
  t.after(()=>mf.dispose());const db=await mf.getD1Database('DB');
  for(const name of ['schema.sql','release-earned-economy-candidate.sql']){
    const sql=readFileSync(new URL('../'+name,import.meta.url),'utf8').replace(/^--.*$/gm,'').split(';').map(s=>s.trim()).filter(Boolean);await db.batch(sql.map(s=>db.prepare(s)));
  }
  let time=Math.floor(Date.now()/1000);
  await db.batch([A,B].map(a=>db.prepare('INSERT INTO release_users(id) VALUES(?)').bind(a)));
  const ha=hash('a'),hb=hash('b'),hr=hash('revocation');
  for(const [h,a] of [[ha,A],[hb,B],[hr,A]])await db.prepare('INSERT INTO release_sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').bind(h,a,time+3600).run();
  const opts={sessionHash:ha,replayRuns:true,now:()=>time,randomSeed:()=>123456789};
  const x=createEarnedEconomyD1Candidate(db,opts),y=createEarnedEconomyD1Candidate(db,opts);
  const other=createEarnedEconomyD1Candidate(db,{...opts,sessionHash:hb});
  const ordinary=createEarnedEconomyD1Candidate(db,{sessionHash:ha,now:()=>time});
  const start={id:'first',baseVersion:0,stage:1,previousRunId:null};
  await assert.rejects(ordinary.issueReplayRun(A,start),/replay_disabled/);
  await assert.rejects(x.issueReplayRun(A,{...start,stage:2}),/stage_locked/);
  await assert.rejects(x.issueReplayRun(A,{...start,seed:123}),/invalid_run_request/);
  const starts=await Promise.all([x.issueReplayRun(A,start),y.issueReplayRun(A,start)]);
  assert.deepEqual(starts.map(s=>s.replayed).sort(),[false,true]);assert.deepEqual(starts[0].effect,starts[1].effect);
  const issued=starts[0].effect;assert.equal(issued.spec.ship,'mint');assert.equal(issued.spec.stage,1);assert.equal((await x.read(A)).version,1);
  await assert.rejects(x.issueReplayRun(A,{...start,id:'another',baseVersion:1}),/run_already_active/);
  const {frames,result}=pilot(issued.spec);assert.deepEqual(result.reward,{credits:15,crystals:1});
  await assert.rejects(x.finishReplayRun(A,{id:'first',frames,reward:{credits:9999}}),/invalid_run_proof/);
  await assert.rejects(other.finishReplayRun(B,{id:'first',frames}),/unknown_run/);
  await assert.rejects(x.finishReplayRun(A,{id:'first',frames}),/run_too_fast/);
  time+=Math.ceil(result.ticks/TICK_RATE);
  const finishes=await Promise.all([x.finishReplayRun(A,{id:'first',frames}),y.finishReplayRun(A,{id:'first',frames})]);
  assert.deepEqual(finishes.map(s=>s.replayed).sort(),[false,true]);assert.deepEqual(finishes[0].effect.result,result);
  assert.deepEqual((await y.read(A)).wallet,result.reward);assert.deepEqual((await other.read(B)).wallet,{credits:0,crystals:0});
  const changed=structuredClone(frames);changed[0][2]=changed[0][2]===1?0:1;await assert.rejects(x.finishReplayRun(A,{id:'first',frames:changed}),/operation_id_reused/);
  assert.equal((await x.read(A)).version,2);
  // A second completed stage 1 can fund an actual shop purchase.
  const second=await y.issueReplayRun(A,{id:'second',baseVersion:2,stage:1,previousRunId:null});
  const again=pilot(second.effect.spec);time+=Math.ceil(again.result.ticks/TICK_RATE);
  await x.finishReplayRun(A,{id:'second',frames:again.frames});
  assert.deepEqual((await x.read(A)).wallet,{credits:30,crystals:2});
  const purchase=await y.apply(A,{id:'purchase',baseVersion:4,action:'buy_ship',ship:'gold'});
  assert.deepEqual(purchase.state.wallet,{credits:0,crystals:2});assert.deepEqual(purchase.state.owned,['mint','gold']);
  // Continuation uses server-stored carry, not user-supplied values.
  const next=await x.issueReplayRun(A,{id:'next',baseVersion:5,stage:2,previousRunId:'second'});
  assert.deepEqual(next.effect.spec.carry,again.result.carry);assert.equal(next.effect.spec.ship,'gold');
  const nextFrames=pilot(next.effect.spec).frames;
  time=next.effect.expiresAt+1;await assert.rejects(y.finishReplayRun(A,{id:'next',frames:nextFrames}),/run_expired/);
  const third=await y.issueReplayRun(A,{id:'third',baseVersion:6,stage:1,previousRunId:null});assert.equal(third.version,7);
  const p=pilot(third.effect.spec);time+=Math.ceil(p.result.ticks/TICK_RATE);
  let beforeBatch=true;const revoked=createEarnedEconomyD1Candidate({prepare:db.prepare.bind(db),async batch(statements){if(beforeBatch){beforeBatch=false;await db.prepare('UPDATE release_sessions SET revoked_at=? WHERE token_hash=?').bind(time,hr).run();}return db.batch(statements);}},
    {...opts,sessionHash:hr});
  await assert.rejects(revoked.finishReplayRun(A,{id:'third',frames:p.frames}),/unauthorized/);
  assert.equal((await x.read(A)).version,7);assert.deepEqual((await x.read(A)).wallet,{credits:0,crystals:2});
  const finished=await x.finishReplayRun(A,{id:'third',frames:p.frames});assert.equal(finished.version,8);
  assert.equal((await y.finishReplayRun(A,{id:'third',frames:p.frames})).replayed,true);
  assert.equal((await x.read(A)).wallet.credits,p.result.reward.credits);
});
