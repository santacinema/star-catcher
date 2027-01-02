import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Miniflare} from 'miniflare';
import {createEarnedEconomyD1Candidate} from '../release-earned-economy-d1.mjs';
const A='12345678-1234-4234-8234-123456789abc',B='12345678-1234-4234-8234-123456789def';
test('disposable D1 persists earned state and receipt CAS across independent adapters',async t=>{
  const mf=new Miniflare({host:'127.0.0.1',port:0,telemetry:{enabled:false},enableDevRegistry:false,
    workers:[{config:{name:'economy-disposable-test',compatibilityDate:'2025-12-01',manifest:{mainModule:'test.mjs',modules:{'test.mjs':{type:'esm',contents:'export default {fetch(){return new Response("test-only")}}'}}},env:{DB:{type:'d1',id:'economy-disposable-test'}}}}]});
  t.after(()=>mf.dispose());const db=await mf.getD1Database('DB');
  for(const name of ['schema.sql','release-earned-economy-candidate.sql']){
    const sql=readFileSync(new URL('../'+name,import.meta.url),'utf8').replace(/^--.*$/gm,'').split(';').map(s=>s.trim()).filter(Boolean);await db.batch(sql.map(s=>db.prepare(s)));
  }
  await db.batch([A,B].map(a=>db.prepare('INSERT INTO release_users(id) VALUES(?)').bind(a)));
  const x=createEarnedEconomyD1Candidate(db),y=createEarnedEconomyD1Candidate(db);
  assert.deepEqual((await x.read(A)).wallet,{credits:0,crystals:0});
  await assert.rejects(x.read('12345678-1234-4234-8234-123456789aaa'),/unknown_account/);
  const started=await Promise.all([x.beginVerifiedRun(A,{runId:'fund',baseVersion:0}),y.beginVerifiedRun(A,{runId:'fund',baseVersion:0})]);
  assert.deepEqual(started.map(s=>s.replayed).sort(),[false,true]);
  await assert.rejects(y.finishVerifiedRun(B,{runId:'fund',credits:200,crystals:100}),/unknown_run/);
  const grants=await Promise.all([x.finishVerifiedRun(A,{runId:'fund',credits:200,crystals:100}),y.finishVerifiedRun(A,{runId:'fund',credits:200,crystals:100})]);
  assert.deepEqual(grants.map(s=>s.replayed).sort(),[false,true]);assert.deepEqual((await y.read(A)).wallet,{credits:200,crystals:100});
  const gold={id:'gold',baseVersion:2,action:'buy_ship',ship:'gold'},nebula={id:'nebula',baseVersion:2,action:'buy_ship',ship:'nebula'};
  const spends=await Promise.all([x.apply(A,gold),y.apply(A,nebula)]);
  assert.equal(spends.filter(s=>s.conflict).length,1);const winner=spends[0].conflict?nebula:gold;
  const duplicate=await y.apply(A,winner);assert.equal(duplicate.replayed,true);assert.equal(duplicate.version,3);
  assert.equal((await x.read(A)).wallet.credits,winner.ship==='gold'?170:140);
  await assert.rejects(y.apply(A,{...winner,ship:'phantom'}),/operation_id_reused/);
  await assert.rejects(x.apply(A,{id:'premium',baseVersion:3,action:'buy_ship',ship:'astralTitan'}),/ship_unavailable/);
  const next=await y.apply(A,{id:'special',baseVersion:3,action:'buy_ship',ship:'shadowGhost'});assert.equal(next.state.wallet.crystals,25);
  await assert.rejects(x.apply(A,{id:'upgrade',baseVersion:4,action:'upgrade_ship',ship:'shadowGhost'}),/insufficient_funds/);
  const z=createEarnedEconomyD1Candidate(db);assert.deepEqual(await z.read(A),next.state);assert.deepEqual((await z.read(B)).wallet,{credits:0,crystals:0});
  const counts=await db.prepare('SELECT COUNT(*) AS n FROM release_earned_receipts_candidate WHERE user_id=?').bind(A).first();assert.equal(counts.n,4);
  // A constraint violation in the receipt insertion must undo the preceding CAS.
  await db.prepare('CREATE TRIGGER force_receipt_failure BEFORE INSERT ON release_earned_receipts_candidate WHEN NEW.operation_key=\'command:fault\' BEGIN SELECT RAISE(ABORT,\'synthetic receipt error\'); END;').run();
  await assert.rejects(z.apply(A,{id:'fault',baseVersion:4,action:'select_ship',ship:'mint'}));
  assert.deepEqual(await x.read(A),next.state);assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM release_earned_receipts_candidate WHERE user_id=?').bind(A).first()).n,4);
});
