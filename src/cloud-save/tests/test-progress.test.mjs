import test from 'node:test';
import assert from 'node:assert/strict';
import {readTestProgress,validateTestProgress,planTestProgressRestore,TEST_PROGRESS_KEYS,createTestProgressSync} from '../test-progress.mjs';
const values={
 'star-catcher-galaxy-v1':'{"completed":2,"selectedWorldId":"first-flight"}',
 'star-catcher-best':'39','star-catcher-credits-v1':'22','star-catcher-crystals-v1':'2','star-catcher-crystals-migrated-v1':'1',
 'star-catcher-achievements-v1':'{"unlocked":["first","clean"],"crystals":2,"gold":1}',
 'star-catcher-shop-v1':'{"owned":["mint","shadowGhost","astralTitan"],"selected":"astralTitan"}',
 'star-catcher-ship-upgrades-v1':'{"shadowGhost":2,"starGuardian":1}',
 'star-catcher-store-v1':'{"engine":2,"collector":1,"shield":4}',
 'star-catcher-store-runs-v1':'{"engine":8,"collector":4,"scanner":0}', 'star-catcher-graphics-v1':'low'
};
const storage={getItem:k=>values[k]??null};
test('all ten test keys roundtrip; premium entitlement and device migration excluded',()=>{
 const s=readTestProgress(storage);assert.equal(s.currency.credits,22);assert.equal(s.currency.crystals,2);assert.equal(s.statistics.bestScore,39);assert.deepEqual(s.ships,{ownedSkins:['mint','shadowGhost'],selectedSkin:'mint'});assert.equal(s.upgrades.ship.shadowGhost,2);assert.equal(s.upgrades.storeRuns.engine,8);
 const restored=planTestProgressRestore(s);assert.deepEqual(Object.keys(restored).sort(),[...TEST_PROGRESS_KEYS].sort());assert.equal(restored['star-catcher-crystals-migrated-v1'],undefined);assert.deepEqual(readTestProgress({getItem:k=>restored[k]??null}),s);
});
test('strict validation refuses fake premium, unknown fields, duplicates, coercion and out-of-range upgrades',()=>{
 const s=readTestProgress(storage);for(const mutate of [x=>x.ships.ownedSkins.push('astralTitan'),x=>x.ships.selectedSkin='astralTitan',x=>x.ships.premium=true,x=>x.currency.credits='22',x=>x.currency.crystals=-1,x=>x.upgrades.ship.shadowGhost=4,x=>x.achievements.unlocked.push('first'),x=>x.entitlements=['astralTitan'],x=>x.currency.extra=1]){const bad=structuredClone(s);mutate(bad);assert.throws(()=>validateTestProgress(bad));}
});
test('test sync is separate, validates response and handles conflict without retry',async()=>{
 const save=readTestProgress(storage),calls=[];
 const sync=createTestProgressSync({newId:()=> 'test',request:async(path,options)=>{calls.push(path);return options.method==='GET'?Response.json({ok:true,version:1,save}):Response.json({code:'SAVE_VERSION_CONFLICT',version:2},{status:409});}});
 assert.equal((await sync.load()).version,1);assert.deepEqual(await sync.upload(save,1),{conflict:true,version:2});assert.deepEqual(calls,['/sandbox/test-progress','/sandbox/test-progress']);
});
