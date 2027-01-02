import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Miniflare} from 'miniflare';
import {createReleaseWorker} from '../worker.mjs';
import {createEarnedEconomyD1Candidate} from '../release-earned-economy-d1.mjs';
import {createEarnedEconomyClient} from '../../../src/cloud-save/release-earned-economy-client.mjs';
import {createRunRecorder} from '../../../src/cloud-save/release-run-recorder.mjs';
import {RELEASE_PROFILES} from '../../../src/cloud-save/release-profiles.mjs';
const {app:APP,api:API}=RELEASE_PROFILES.preview,ORIGIN=new URL(APP).origin;
const A='12345678-1234-4234-8234-123456789abc',B='12345678-1234-4234-8234-123456789def';
const TA='a'.repeat(64),T2='b'.repeat(64),TB='c'.repeat(64);
const hash=v=>createHash('sha256').update(v).digest('hex');
const start='/api/earned-economy/run/start',finish='/api/earned-economy/run/finish',profile='/api/earned-economy/profile';
function pilot(issued){
  const rec=createRunRecorder(issued);
  for(let v=rec.view();v.status==='playing';v=rec.view()){
    const good=v.items.filter(o=>o.type!=='bomb'&&o.y+o.r>=425&&o.y-o.r<=474).sort((a,b)=>a.type==='star'&&b.type!=='star'?-1:b.type==='star'&&a.type!=='star'?1:b.y-a.y);
    const bombs=v.items.filter(o=>o.type==='bomb'&&o.y+o.r>=425&&o.y-o.r<=474);
    const x=good.find(o=>!bombs.some(b=>Math.abs(o.x-b.x)<88))?.x;
    rec.pointer(x===undefined?(bombs.some(o=>o.x<400)?761:39):x,{left:0,width:800});if(v.cooldown===0)rec.activate();rec.step();
  }return rec.proof();
}
test('isolated HTTP replay, authenticated client and independent sessions share only verified wallet and progress',async t=>{
  const mf=new Miniflare({host:'127.0.0.1',port:0,telemetry:{enabled:false},enableDevRegistry:false,
    workers:[{config:{name:'replay-http-disposable',compatibilityDate:'2025-12-01',manifest:{mainModule:'test.mjs',modules:{'test.mjs':{type:'esm',contents:'export default {fetch(){return new Response("test-only")}}'} }},env:{DB:{type:'d1',id:'replay-http-disposable'}}}}]});
  t.after(()=>mf.dispose());const db=await mf.getD1Database('DB');
  for(const name of ['schema.sql','release-earned-economy-candidate.sql']){
    const sql=readFileSync(new URL('../'+name,import.meta.url),'utf8').replace(/^--.*$/gm,'').split(';').map(s=>s.trim()).filter(Boolean);await db.batch(sql.map(s=>db.prepare(s)));
  }
  let tick=Math.floor(Date.now()/1000),seq=0;
  await db.batch([A,B].map(a=>db.prepare('INSERT INTO release_users(id) VALUES(?)').bind(a)));
  for(const [token,a] of [[TA,A],[T2,A],[TB,B]])await db.prepare('INSERT INTO release_sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').bind(hash(token),a,tick+3600).run();
  const worker=createReleaseWorker({economyCandidateFactory:(db,opts)=>createEarnedEconomyD1Candidate(db,{...opts,randomSeed:()=>123456789}),now:()=>tick});
  const ordinary=createReleaseWorker({now:()=>tick});
  const env={RELEASE_ENABLED:'true',RELEASE_DB:db,RELEASE_EARNED_ECONOMY_ENABLED:'true',RELEASE_EARNED_REPLAY_ENABLED:'true'};
  function req(p,{token=TA,method='GET',body,origin=ORIGIN,url=API,settings=env,instance=worker,raw=false}={}){
    const headers={'CF-Connecting-IP':'test-ip-'+(++seq),Origin:origin};if(token)headers.Authorization='Bearer '+token;
    if(body!==undefined)headers['Content-Type']='application/json';
    return instance.fetch(new Request(url+p,{method,headers,...(body===undefined?{}:{body:raw?body:JSON.stringify(body)})}),settings);
  }
  const client=token=>createEarnedEconomyClient({replayRuns:true,request:(p,opts)=>req(p,{token,...opts,raw:true})});
  const alice=client(TA),second=client(T2),bob=client(TB);
  const a={id:'stage-one',baseVersion:0,stage:1,previousRunId:null};
  for(const settings of [{...env,RELEASE_EARNED_REPLAY_ENABLED:'false'},{...env,RELEASE_EARNED_ECONOMY_ENABLED:'false'}])assert.equal((await req(start,{method:'POST',body:a,settings})).status,404);
  assert.equal((await req(start,{method:'POST',body:a,instance:ordinary})).status,404);
  assert.equal((await req(start,{method:'POST',body:a,origin:'https://wrong.invalid'})).status,403);
  assert.equal((await req(start,{method:'POST',body:a,url:'https://star-catcher-api.santacinema.workers.dev'})).status,404);
  assert.equal((await req(start,{method:'POST',body:a,token:null})).status,401);
  assert.equal((await req(start)).status,405);
  assert.equal((await req(finish,{method:'POST',body:' '.repeat(32769),raw:true})).status,400);
  assert.equal((await req(finish,{method:'POST',body:{id:'stage-one',frames:[[0,0,0]],credits:9999}})).status,400);
  assert.equal((await req(start,{method:'POST',body:{...a,seed:123}})).status,400);
  assert.deepEqual((await alice.issueRun({...a,stage:2})),{denied:'stage_locked'});
  const initial=await alice.loadProfile();assert.deepEqual(initial.state.wallet,{credits:0,crystals:0});assert.deepEqual(initial.progress,{completed:0,bestScore:0,achievements:{unlocked:[],crystals:0,gold:0}});
  const issued=await alice.issueRun(a);assert.deepEqual((await second.issueRun(a)).effect,issued.effect);
  assert.deepEqual(await alice.issueRun({...a,id:'another',baseVersion:1}),{denied:'run_already_active'});
  const proof=pilot(issued.effect);
  assert.equal((await req(finish,{method:'POST',body:proof,token:TB})).status,404);
  assert.deepEqual(await alice.finishRun(proof),{denied:'run_too_fast'});
  tick+=Math.ceil(proof.frames.length/60);
  const done=await alice.finishRun(proof);assert.equal(done.effect.result.status,'completed');assert.deepEqual(done.state.wallet,{credits:15,crystals:1});
  assert.equal((await second.finishRun(proof)).replayed,true);
  const changed=structuredClone(proof);changed.frames[0][2]^=1;assert.deepEqual(await alice.finishRun(changed),{denied:'operation_id_reused'});
  const restored=await second.loadProfile();assert.deepEqual(restored.state.wallet,{credits:15,crystals:1});assert.deepEqual(restored.progress,{completed:1,bestScore:32,achievements:{unlocked:['first','clean','combo'],crystals:1,gold:0}});
  assert.deepEqual(await bob.loadProfile(),initial);
  // A legacy v2 save cannot alter this authoritative projection.
  const legacy={schemaVersion:2,progress:{galaxy:{completed:8,selectedWorldId:'ice-abyss'}},settings:{graphicsQuality:'high'},statistics:{bestScore:999,achievements:{unlocked:['first','crystals','gold','clean','combo','winner'],crystals:999,gold:999}}};
  await db.prepare('INSERT INTO release_saves(user_id,save_json,version) VALUES(?,?,1)').bind(A,JSON.stringify(legacy)).run();
  assert.deepEqual(await second.loadProfile(),restored);
  // Revoked independent session loses access, including new profile endpoint.
  await db.prepare('UPDATE release_sessions SET revoked_at=? WHERE token_hash=?').bind(tick,hash(T2)).run();
  assert.equal((await req(profile,{token:T2})).status,401);
  const next=await alice.issueRun({id:'stage-two',baseVersion:2,stage:2,previousRunId:a.id});
  assert.deepEqual(next.effect.spec.carry,done.effect.result.carry);
  tick=next.effect.expiresAt+1;assert.deepEqual(await alice.finishRun(pilot(next.effect)),{denied:'run_expired'});
  assert.equal((await alice.loadProfile()).state.version,3);
  assert.deepEqual((await alice.loadProfile()).progress,restored.progress);
  const disabled=createEarnedEconomyClient({request:()=>{throw Error('must not fetch');}});
  await assert.rejects(disabled.loadProfile(),/disabled/);await assert.rejects(disabled.issueRun(a),/disabled/);
  await assert.rejects(alice.finishRun({...proof,reward:999}),/Invalid run proof/);
});
