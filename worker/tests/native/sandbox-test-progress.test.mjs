import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {Miniflare} from 'miniflare';
import worker from '../../sandbox/entry.mjs';
import {readTestProgress,createTestProgressSync} from '../../../src/cloud-save/test-progress.mjs';
const origin='https://star-catcher-preview.santacinema.workers.dev',api='https://star-catcher-sandbox-api.santacinema.workers.dev';
async function scenario(t,w){
 const mf=new Miniflare({host:'127.0.0.1',port:0,telemetry:{enabled:false},enableDevRegistry:false,workers:[{config:{name:'snapshot-test',compatibilityDate:'2025-12-01',manifest:{mainModule:'test.mjs',modules:{'test.mjs':{type:'esm',contents:'export default {fetch(){return new Response("test")}}'}}},env:{DB:{type:'d1',id:'snapshot-test'}}}}]});t.after(()=>mf.dispose());
 const db=await mf.getD1Database('DB');for(const file of ['../sandbox/bootstrap-auth.sql','0002_auth_rate_limits.sql','0003_player_saves.sql','0004_payment_sandbox.sql','0005_sandbox_test_progress.sql','../sandbox/identity.sql']){const statements=readFileSync(new URL('../../migrations/'+file,import.meta.url),'utf8').replace(/^--.*$/gm,'').split(';').map(x=>x.trim()).filter(Boolean);await db.batch(statements.map(s=>db.prepare(s)));}
 await db.batch([db.prepare("INSERT INTO users(id) VALUES ('a'),('b')"),...['a','b','c'].map((token,i)=>db.prepare('INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES (?,?,?,?)').bind('s'+i,i===2?'b':'a',createHash('sha256').update(token.repeat(64)).digest('hex'),Math.floor(Date.now()/1000)+900))]);
 const env={SANDBOX_ENABLED:'true',SANDBOX_PREVIEW_ENABLED:'true',SANDBOX_TEST_PROGRESS_ENABLED:'true',SANDBOX_DB:db};
 const request=(token,settings=env,host=api,o=origin)=>(path,options={})=>w.fetch(new Request(host+path,{...options,headers:{Origin:o,...(token?{Authorization:'Bearer '+token.repeat(64)}:{}),...options.headers}}),settings);
 const a=request('a'),b=request('b'),c=request('c'),path='/sandbox/test-progress';const syncA=createTestProgressSync({request:a}),syncB=createTestProgressSync({request:b});
 const local={'star-catcher-credits-v1':'22','star-catcher-crystals-v1':'2','star-catcher-best':'39','star-catcher-shop-v1':'{"owned":["mint","shadowGhost"],"selected":"shadowGhost"}','star-catcher-ship-upgrades-v1':'{"shadowGhost":1}'};const save=readTestProgress({getItem:k=>local[k]??null});
 assert.equal((await request('a',{...env,SANDBOX_TEST_PROGRESS_ENABLED:'false'})(path)).status,404);assert.equal((await request('a',env,'https://other.invalid')(path)).status,404);assert.equal((await request('a',env,api,'https://santacinema.github.io')(path)).status,403);assert.equal((await request(null)(path)).status,401);
 assert.equal((await syncA.load()).version,0);assert.equal((await syncA.upload(save,0)).version,1);assert.deepEqual((await syncB.load()).save,save);assert.equal((await (await c(path)).json()).version,0);
 const competing=await Promise.all([syncA.upload(save,1),syncB.upload(save,1)]);assert.equal(competing.filter(x=>x.conflict).length,1);assert.equal((await syncB.load()).version,2);
 const invalid=structuredClone(save);invalid.ships.ownedSkins.push('astralTitan');const put=(s)=>a(path,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({baseVersion:2,clientSaveId:'forged',save:s})});assert.equal((await put(invalid)).status,400);
 assert.equal((await a(path,{method:'PUT',headers:{'Content-Type':'application/json'},body:'x'.repeat(9000)})).status,413);
 assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM player_entitlements').first()).n,0);assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM player_saves').first()).n,0);
 await db.prepare("UPDATE sessions SET revoked_at=unixepoch() WHERE id='s1'").run();assert.equal((await b(path)).status,401);
}
test('isolated full test snapshot on source worker: same account, conflict, premium rejected',t=>scenario(t,worker));
test('isolated full test snapshot on exact dashboard bundle',async t=>{const dir=mkdtempSync(join(tmpdir(),'test-progress-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const file=join(dir,'worker.mjs');execFileSync(process.execPath,[fileURLToPath(new URL('../../../scripts/build-worker-dashboard.mjs',import.meta.url)),file]);await scenario(t,(await import(pathToFileURL(file).href)).default);});
