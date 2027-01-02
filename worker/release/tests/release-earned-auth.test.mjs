import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Miniflare} from 'miniflare';
import {createReleaseWorker} from '../worker.mjs';
import {createEarnedEconomyD1Candidate} from '../release-earned-economy-d1.mjs';
import {RELEASE_PROFILES} from '../../../src/cloud-save/release-profiles.mjs';
const {app:APP,api:API}=RELEASE_PROFILES.preview,ORIGIN=new URL(APP).origin;
const A='12345678-1234-4234-8234-123456789abc',B='12345678-1234-4234-8234-123456789def';
const tokenA='a'.repeat(64),tokenB='b'.repeat(64),tokenRace='c'.repeat(64),tokenExpire='d'.repeat(64);
const hash=v=>createHash('sha256').update(v).digest('hex');
test('earned economy candidate route requires explicit injection, flag, isolated marker and active account session',async t=>{
  const mf=new Miniflare({host:'127.0.0.1',port:0,telemetry:{enabled:false},enableDevRegistry:false,
    workers:[{config:{name:'earned-auth-disposable',compatibilityDate:'2025-12-01',manifest:{mainModule:'test.mjs',modules:{'test.mjs':{type:'esm',contents:'export default {fetch(){return new Response("test-only")}}'} }},env:{DB:{type:'d1',id:'earned-auth-disposable'}}}}]});
  t.after(()=>mf.dispose());const db=await mf.getD1Database('DB');
  for(const name of ['schema.sql','release-earned-economy-candidate.sql']){
    const sql=readFileSync(new URL('../'+name,import.meta.url),'utf8').replace(/^--.*$/gm,'').split(';').map(s=>s.trim()).filter(Boolean);await db.batch(sql.map(s=>db.prepare(s)));
  }
  let tick=Math.floor(Date.now()/1000),seq=0;
  await db.batch([A,B].map(a=>db.prepare('INSERT INTO release_users(id) VALUES(?)').bind(a)));
  for(const [token,a,expiry] of [[tokenA,A,tick+600],[tokenB,B,tick+600],[tokenRace,A,tick+600],[tokenExpire,A,tick+600]])await db.prepare('INSERT INTO release_sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').bind(hash(token),a,expiry).run();
  const trusted=createEarnedEconomyD1Candidate(db);
  await trusted.beginVerifiedRun(A,{runId:'fund',baseVersion:0});
  await trusted.finishVerifiedRun(A,{runId:'fund',credits:200,crystals:100});
  let beforeBatch=null;
  const factory=(real,opts)=>createEarnedEconomyD1Candidate({prepare:real.prepare.bind(real),async batch(statements){
    if(beforeBatch){const fn=beforeBatch;beforeBatch=null;await fn();}
    return real.batch(statements);
  }},opts);
  const worker=createReleaseWorker({economyCandidateFactory:factory,now:()=>tick}),ordinary=createReleaseWorker({now:()=>tick});
  const env={RELEASE_ENABLED:'true',RELEASE_DB:db,RELEASE_EARNED_ECONOMY_ENABLED:'true'};
  const path='/api/earned-economy',cmd=path+'/command';
  function call(p,{token=tokenA,method='GET',body,origin=ORIGIN,url=API,settings=env,instance=worker}={}){
    const headers={'CF-Connecting-IP':'test-ip-'+(++seq),Origin:origin};if(token)headers.Authorization='Bearer '+token;
    if(body!==undefined)headers['Content-Type']='application/json';
    return instance.fetch(new Request(url+p,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})}),settings);
  }
  assert.equal((await call(path,{instance:ordinary})).status,404);
  assert.equal((await call(path,{settings:{...env,RELEASE_EARNED_ECONOMY_ENABLED:'false'}})).status,404);
  assert.equal((await call(path,{origin:'https://wrong.invalid'})).status,403);
  assert.equal((await call(path,{url:'https://star-catcher-api.santacinema.workers.dev'})).status,404);
  assert.equal((await call(path,{token:null})).status,401);
  assert.equal((await call(path,{token:'f'.repeat(64)})).status,401);
  await db.prepare('DELETE FROM release_earned_economy_marker').run();assert.equal((await call(path)).status,404);
  await db.prepare("INSERT INTO release_earned_economy_marker VALUES ('star-catcher-earned-economy-candidate-v1')").run();
  assert.equal((await call('/api/earned-economy/grant',{method:'POST',body:{credits:9999}})).status,404);
  assert.equal((await call('/api/earned-economy/run/start',{method:'POST',body:{}})).status,404);
  assert.equal((await call(cmd)).status,405);
  const read=async(token=tokenA)=>(await(await call(path,{token})).json()).state;
  assert.equal((await read()).version,2);assert.deepEqual((await read()).wallet,{credits:200,crystals:100});
  assert.deepEqual((await read(tokenB)).wallet,{credits:0,crystals:0});
  const buy={id:'buy',baseVersion:2,action:'buy_ship',ship:'gold'};
  for(const forged of [{...buy,price:0},{...buy,accountId:B},{...buy,credits:1000},{id:'grant',baseVersion:2,action:'grant',credits:1000}]){
    assert.equal((await call(cmd,{method:'POST',body:forged})).status,400);
  }
  assert.equal((await call(cmd,{method:'POST',body:{...buy,ship:'astralTitan'}})).status,409);
  assert.equal((await call(cmd,{method:'POST',token:tokenB,body:buy})).status,409);
  const r=await call(cmd,{method:'POST',body:buy});assert.equal(r.status,200);assert.equal((await r.json()).state.wallet.credits,170);
  assert.equal((await(await call(cmd,{method:'POST',body:buy})).json()).replayed,true);
  assert.equal((await call(cmd,{method:'POST',body:{...buy,id:'stale',ship:'nebula'}})).status,409);
  assert.equal((await read()).version,3);
  // Revocation beyond request parsing and after the first account read: only
  // the SQL transaction predicate stops the pending write.
  beforeBatch=()=>db.prepare('UPDATE release_sessions SET revoked_at=? WHERE token_hash=?').bind(tick,hash(tokenRace)).run();
  const stale={id:'revoked',baseVersion:3,action:'buy_ship',ship:'nebula'};
  assert.equal((await call(cmd,{token:tokenRace,method:'POST',body:stale})).status,401);
  assert.equal((await read()).version,3);assert.equal((await read()).wallet.credits,170);
  assert.equal((await call(path,{token:tokenRace})).status,401);
  // The write-time check also sees expiry after the body/first route check.
  beforeBatch=()=>db.prepare('UPDATE release_sessions SET expires_at=? WHERE token_hash=?').bind(tick,hash(tokenExpire)).run();
  assert.equal((await call(cmd,{token:tokenExpire,method:'POST',body:{...stale,id:'expired'}})).status,401);
  assert.equal((await read()).version,3);
  const restricted=createEarnedEconomyD1Candidate(db,{sessionHash:hash(tokenA),now:()=>tick});
  await assert.rejects(restricted.read(B),/unauthorized/);await assert.rejects(restricted.beginVerifiedRun(A,{runId:'forged',baseVersion:3}),/internal_only/);
  await assert.rejects(restricted.finishVerifiedRun(A,{runId:'fund',credits:9999,crystals:9}),/internal_only/);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM release_earned_receipts_candidate WHERE user_id=?').bind(A).first()).n,3);
});
