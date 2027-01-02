import test from 'node:test';
import assert from 'node:assert/strict';
import {createReleaseProgress,recoverInterruptedRestore,OWNER_KEY,BACKUP_KEY,PENDING_KEY,AUTOSAVE_MS} from '../release-progress.mjs';
import {planSafeRestore,SYNC_KEYS,ACHIEVEMENTS_KEY} from '../safe-sync.mjs';
const A='12345678-1234-4234-8234-123456789abc',B='12345678-1234-4234-8234-123456789def';
const snap=(completed=5,bestScore=789)=>({schemaVersion:1,progress:{galaxy:{completed,selectedWorldId:'comet-belt'}},settings:{graphicsQuality:'balanced'},statistics:{bestScore}});
const copy=x=>structuredClone(x);
function fixture({owner=null,remote=snap(4,456),version=2,writable=true,initial=snap()}={}){
  let active=A,local=copy(initial),disk=new Map(Object.entries(planSafeRestore(local))),uploads=[],loads=0,error=null,fail=null,conflict=false,onUpload=null,onLoad=null,allowed=true;
  disk.set('star-catcher-credits-v1','112');
  if(owner)disk.set(OWNER_KEY,owner);
  const storage={getItem:k=>disk.get(k)??null,setItem(k,v){if(fail?.(k,v))throw Error('disk failure');disk.set(k,v);},removeItem(k){if(fail?.(k,null))throw Error('disk failure');disk.delete(k);}};
  const bridge={writable,read:()=>copy(local),canRestore:()=>allowed,apply(s){local=copy(s);}};
  const client={account:()=>active,sync:()=>({async load(){loads++;if(onLoad)await onLoad();return {save:copy(remote),version};},
    async upload(s,v){uploads.push({account:active,save:copy(s),base:v});if(onUpload)await onUpload();if(error)throw error;if(conflict||v!==version)return {conflict:true,version};remote=copy(s);return {conflict:false,version:++version};}})};
  const ctl=createReleaseProgress({storage,bridge,client,now:()=>123});
  return {ctl,storage,bridge,disk,uploads,local:()=>copy(local),loads:()=>loads,change:s=>{local=copy(s);},switch:a=>{active=a;},fail:f=>{fail=f;},setError:e=>{error=e;},conflict:()=>{conflict=true;},setCloud:(s,v)=>{remote=s;version=v;},onUpload:f=>{onUpload=f;},onLoad:f=>{onLoad=f;},allow:v=>{allowed=v;}};
}
test('no account mutation on review, default-off 15-second autosave, no duplicate unchanged autosaves',async()=>{
  const f=fixture();assert.equal(AUTOSAVE_MS,15000);
  const disk=new Map(f.disk);assert.equal(await f.ctl.tick(),false);
  const r=await f.ctl.review();assert.equal(r.local.statistics.bestScore,789);assert.equal(r.remote.save.statistics.bestScore,456);
  assert.deepEqual(f.disk,disk);assert.equal(f.uploads.length,0);
  await f.ctl.adopt();assert.equal(f.storage.getItem(OWNER_KEY),A);assert.equal(f.uploads[0].base,2);
  assert.equal(await f.ctl.tick(),false);f.ctl.enableAuto();assert.equal(await f.ctl.tick(),false);
  f.change(snap(6,999));assert.equal(await f.ctl.tick(),true);assert.equal(f.uploads[1].base,3);
  assert.equal(await f.ctl.tick(),false);assert.equal(f.disk.get('star-catcher-credits-v1'),'112');
});
test('restore rechecks cloud version, backs up raw and live state, updates runtime, leaves economy alone',async()=>{
  const f=fixture({owner:B});f.change(snap(5,1010));await f.ctl.review();
  assert.equal(f.ctl.state().canAdopt,false);assert.equal(f.ctl.state().canRestore,true);
  await assert.rejects(f.ctl.adopt(),/foreign-owner/);assert.equal(f.uploads.length,0);
  await f.ctl.restore();assert.equal(f.loads(),2);assert.equal(f.local().statistics.bestScore,456);
  assert.equal(f.storage.getItem(OWNER_KEY),A);assert.equal(f.storage.getItem(PENDING_KEY),null);
  const b=JSON.parse(f.storage.getItem(BACKUP_KEY));assert.equal(b.owner,B);assert.equal(b.save.statistics.bestScore,1010);assert.equal(b.raw[SYNC_KEYS[1]],'789');
  assert.equal(f.disk.get('star-catcher-credits-v1'),'112');assert.equal(f.ctl.state().auto,false);
  assert.equal(f.uploads.length,0);assert.equal(f.ctl.backup(),null);f.switch(B);assert.ok(f.ctl.backup());
});
test('stale comparison refuses local and remote changes before any restore',async()=>{
  const f=fixture();await f.ctl.review();f.change(snap(6));await assert.rejects(f.ctl.restore(),/local-changed/);
  await f.ctl.review();f.setCloud(snap(7),3);await assert.rejects(f.ctl.restore(),/cloud-changed/);assert.equal(f.storage.getItem(BACKUP_KEY),null);
  assert.equal(f.ctl.state().notice,'conflict');assert.equal(f.storage.getItem(OWNER_KEY),null);
});
test('backup failure and write failure abort or roll back without touching currency',async()=>{
  const f=fixture();await f.ctl.review();f.fail(k=>k===BACKUP_KEY);await assert.rejects(f.ctl.restore(),/disk failure/);assert.equal(f.local().statistics.bestScore,789);
  f.fail(null);await f.ctl.review();let once=true;f.fail((k,v)=>{if(once&&k===SYNC_KEYS[1]&&v==='456'){once=false;return true;}return false;});
  await assert.rejects(f.ctl.restore(),/disk failure/);assert.equal(f.storage.getItem(SYNC_KEYS[1]),'789');assert.equal(f.storage.getItem(OWNER_KEY),null);
  assert.equal(f.local().statistics.bestScore,789);assert.equal(f.storage.getItem(PENDING_KEY),null);assert.equal(f.ctl.state().notice,'restore-failed');
});
test('interrupted restore journal recovers original storage and owner before game start',()=>{
  const f=fixture({owner:B});const raw=Object.fromEntries(SYNC_KEYS.map(k=>[k,f.storage.getItem(k)]));
  const pending=JSON.stringify({version:1,owner:B,save:snap(),raw,createdAt:123});
  f.storage.setItem(BACKUP_KEY,pending);f.storage.setItem(PENDING_KEY,pending);f.storage.setItem(SYNC_KEYS[0],'partial');f.storage.setItem(OWNER_KEY,A);
  assert.equal(recoverInterruptedRestore(f.storage),true);assert.equal(f.storage.getItem(OWNER_KEY),B);
  assert.equal(f.storage.getItem(SYNC_KEYS[0]),raw[SYNC_KEYS[0]]);assert.equal(f.storage.getItem(BACKUP_KEY),pending);assert.equal(recoverInterruptedRestore(f.storage),false);
  f.storage.setItem(PENDING_KEY,'{"version":1,"raw":{"evil":"x"}}');assert.throws(()=>recoverInterruptedRestore(f.storage),/invalid recovery/);
});
test('conflict and network error stop all future automatic uploads, with no retry',async()=>{
  for(const kind of ['conflict','network']){
    const f=fixture();await f.ctl.review();await f.ctl.adopt();f.ctl.enableAuto();f.change(snap(7));
    if(kind==='conflict')f.conflict();else f.setError(Error('offline'));
    assert.equal(await f.ctl.tick(),false);assert.equal(f.ctl.state().auto,false);assert.equal(f.ctl.state().aligned,false);
    assert.equal(await f.ctl.tick(),false);assert.equal(f.uploads.length,2);
  }
});
test('foreign ownership, session expiry, account switch and delayed operations fail closed',async()=>{
  const f=fixture();await f.ctl.review();await f.ctl.adopt();f.ctl.enableAuto();f.switch(B);f.change(snap(7));
  assert.equal(await f.ctl.tick(),false);await f.ctl.review();await assert.rejects(f.ctl.adopt(),/foreign-owner/);assert.equal(f.uploads.length,1);
  f.switch(A);await f.ctl.review();await f.ctl.adopt();f.ctl.enableAuto();f.change(snap(6));let release;f.onUpload(()=>new Promise(r=>release=r));
  const pending=f.ctl.tick();f.switch(null);f.ctl.invalidate();release();assert.equal(await pending,false);assert.equal(f.ctl.state().auto,false);
  f.switch(B);await f.ctl.review();assert.equal(f.ctl.state().canAdopt,false);
});
test('one writer and another-tab detection; unsupported lock/legacy floor are read-only',async()=>{
  const f=fixture();await f.ctl.review();await f.ctl.adopt();f.ctl.enableAuto();f.change(snap(7));let release;f.onUpload(()=>new Promise(r=>release=r));
  const one=f.ctl.tick();assert.equal(await f.ctl.tick(),false);f.ctl.externalChange(SYNC_KEYS[1]);release();assert.equal(await one,false);
  assert.equal(f.ctl.state().blocked,true);await f.ctl.review();assert.equal(f.ctl.state().canAdopt,false);
  const g=fixture({writable:false});await g.ctl.review();assert.equal(g.ctl.state().canRestore,false);await assert.rejects(g.ctl.adopt(),/review-required/);
  const h=fixture();h.allow(false);await h.ctl.review();assert.equal(h.ctl.state().canRestore,false);await assert.rejects(h.ctl.restore(),/restore-not-safe/);
});
test('failed rollback preserves journal and locks out future writes',async()=>{
  const f=fixture();await f.ctl.review();f.fail(k=>k===SYNC_KEYS[1]);await assert.rejects(f.ctl.restore(),/disk failure/);
  assert.equal(f.ctl.state().blocked,true);assert.equal(f.ctl.state().notice,'rollback-failed');assert.ok(f.storage.getItem(PENDING_KEY));
  f.fail(null);assert.equal(recoverInterruptedRestore(f.storage),true);assert.equal(f.storage.getItem(SYNC_KEYS[1]),'789');
});

const v2=(completed=5,best=789,a={unlocked:['first','gold'],crystals:7,gold:5})=>({...snap(completed,best),schemaVersion:2,statistics:{bestScore:best,achievements:a}});
test('v2 achievement restore, account isolation, backup and no crystal wallet mutation',async()=>{
  const f=fixture({initial:v2(),remote:v2(8,434,{unlocked:['first','crystals','winner'],crystals:12,gold:0}),owner:B});
  f.disk.set('star-catcher-crystals-v1','3');
  await f.ctl.review();assert.equal(f.ctl.state().canRestore,true);await f.ctl.restore();
  assert.deepEqual(f.local().statistics.achievements,{unlocked:['first','crystals','winner'],crystals:12,gold:0});
  assert.equal(f.disk.get('star-catcher-crystals-v1'),'3');assert.equal(f.disk.get('star-catcher-credits-v1'),'112');
  assert.equal(JSON.parse(f.disk.get(ACHIEVEMENTS_KEY)).crystals,12);
  f.switch(B);assert.deepEqual(JSON.parse(f.ctl.backup()).save.statistics.achievements,v2().statistics.achievements);
  f.switch(A);assert.equal(f.ctl.backup(),null);
});
test('legacy v1 cannot implicitly claim nonempty achievements even with an older owner marker',async()=>{
  for(const owner of [null,A,B]){const g=fixture({initial:v2(),owner});await g.ctl.review();assert.equal(g.ctl.state().legacyAchievementsBlocked,true);assert.equal(g.ctl.state().canRestore,false);await assert.rejects(g.ctl.restore(),/restore-not-safe/);assert.equal(g.uploads.length,0);}
  const f=fixture({initial:v2(),owner:A,remote:snap(6,234)});await f.ctl.review();await f.ctl.adopt();assert.equal(f.uploads[0].save.schemaVersion,2);f.ctl.enableAuto();assert.equal(await f.ctl.tick(),false);
  const h=fixture({initial:v2(0,0,{unlocked:[],crystals:0,gold:0}),owner:B});await h.ctl.review();assert.equal(h.ctl.state().canRestore,true);await h.ctl.restore();assert.deepEqual(h.local().statistics.achievements,{unlocked:[],crystals:0,gold:0});
});
test('achievement restore interrupted by storage failure rolls back v2 disk and runtime',async()=>{
  const f=fixture({initial:v2(),remote:v2(8,434,{unlocked:['winner'],crystals:12,gold:0})});await f.ctl.review();
  let hit=false;f.fail((k,v)=>{if(!hit&&k===ACHIEVEMENTS_KEY&&JSON.parse(v).crystals===12){hit=true;return true;}return false;});
  await assert.rejects(f.ctl.restore(),/disk failure/);assert.deepEqual(f.local(),v2());assert.deepEqual(JSON.parse(f.disk.get(ACHIEVEMENTS_KEY)),v2().statistics.achievements);
});
