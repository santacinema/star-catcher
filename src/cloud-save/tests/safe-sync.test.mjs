import test from "node:test";
import assert from "node:assert/strict";
import {readSafeLocal,planSafeRestore,createSafeSync,SYNC_KEYS,ACHIEVEMENTS_KEY} from "../safe-sync.mjs";
const storage = values => ({getItem:key=>values[key] ?? null});
const local = {"star-catcher-galaxy-v1":'{"completed":4,"selectedWorldId":"first-flight"}',
  "star-catcher-best":"123","star-catcher-graphics-v1":"high",
  "star-catcher-credits-v1":"99999","star-catcher-shop-v1":'{"owned":["astralTitan"]}'};
test("safe projection and restore exclude all economic and premium fields",()=>{
  const save = readSafeLocal(storage(local));
  assert.deepEqual(Object.keys(save),["schemaVersion","progress","settings","statistics"]);
  assert.deepEqual(Object.keys(planSafeRestore(save)),SYNC_KEYS);
  assert.deepEqual(planSafeRestore(save),Object.fromEntries(SYNC_KEYS.map(k=>[k,local[k]])));
  assert.throws(()=>planSafeRestore({...save,ships:{ownedSkins:["astralTitan"]}}));
});
test("invalid local values fail closed",()=>{
  assert.throws(()=>readSafeLocal(storage({...local,"star-catcher-best":"-1"})));
  assert.throws(()=>readSafeLocal(storage({...local,"star-catcher-galaxy-v1":'{"completed":9}'})));
  assert.throws(()=>readSafeLocal(storage({...local,"star-catcher-graphics-v1":"weird"})));
  assert.equal(readSafeLocal(storage({})).statistics.bestScore,0);
});
test("load, upload and conflict never silently overwrite",async()=>{
  const save = readSafeLocal(storage(local));
  const calls=[];
  const request = async (path,options)=>{
    calls.push([path,options]);
    if(options.method==="GET") return Response.json({ok:true,save:null,version:0,updatedAt:null});
    const body=JSON.parse(options.body);
    assert.deepEqual(body.save,save);
    return body.baseVersion === 0
      ? Response.json({ok:true,version:1,clientSaveId:body.clientSaveId})
      : Response.json({code:"SAVE_VERSION_CONFLICT",version:2},{status:409});
  };
  const sync=createSafeSync({request,newId:()=>"request-1"});
  assert.equal((await sync.load()).version,0);
  assert.equal((await sync.upload(save,0)).version,1);
  assert.deepEqual(await sync.upload(save,1),{conflict:true,version:2});
  assert.equal(calls.length,3);
  assert.equal(calls.every(([path])=>path==="/api/save"),true);
});
test("reject malformed server responses and forged fields",async()=>{
  const save=readSafeLocal(storage(local));
  const sync=createSafeSync({request:async()=>Response.json({ok:true,save:{...save,currency:{}},version:1})});
  await assert.rejects(sync.load());
  await assert.rejects(sync.upload({...save,currency:{}},0));
});

test('v2 only permits known achievements and bounded counters; no premium or wallet',()=>{
  const save=readSafeLocal(storage(local));save.schemaVersion=2;save.statistics.achievements={unlocked:['first','gold'],crystals:3,gold:5};
  assert.deepEqual(JSON.parse(planSafeRestore(save)[ACHIEVEMENTS_KEY]),save.statistics.achievements);
  for(const a of [{unlocked:['first','first'],crystals:0,gold:0},{unlocked:['astralTitan'],crystals:0,gold:0},{unlocked:['winner'],crystals:0,gold:0},{unlocked:[],crystals:-1,gold:0},{unlocked:[],crystals:0,gold:1.5}]){
    assert.throws(()=>planSafeRestore({...save,statistics:{...save.statistics,achievements:a}}));
  }
  assert.throws(()=>planSafeRestore({...save,wallet:{credits:1000}}));assert.throws(()=>planSafeRestore({...save,statistics:{...save.statistics,achievements:{...save.statistics.achievements,balance:1000}}}));
});
