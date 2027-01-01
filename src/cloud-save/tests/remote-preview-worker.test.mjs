import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
test('static HTTPS preview serves isolated game with hashed scripts and narrow CSP',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'star-catcher-preview-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,'worker.mjs');
 execFileSync(process.execPath,[fileURLToPath(new URL('../../../scripts/build-remote-preview-worker.mjs',import.meta.url)),file]);
 const w=(await import(pathToFileURL(file).href)).default;
 const origin='https://star-catcher-preview.santacinema.workers.dev';
 const response=w.fetch(new Request(origin+'/'));assert.equal(response.status,200);
 const html=await response.text(),csp=response.headers.get('Content-Security-Policy');
 assert.equal(response.headers.get('Cache-Control'),'no-store');
 assert.match(csp,/connect-src https:\/\/star-catcher-sandbox-api\.santacinema\.workers\.dev/);
 assert.doesNotMatch(csp,/script-src[^;]*unsafe-inline/);
 assert.match(html,/https-cloud-preview-v1:/);
 assert.doesNotMatch(html,/loopback-cloud-preview-v1:/);
 assert.match(html,/ОНЛАЙН-ТЕСТ/);
 const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);assert.equal(scripts.length,7);
 for(const script of scripts){new vm.Script(script);assert.ok(csp.includes("'sha256-"+createHash('sha256').update(script).digest('base64')+"'"));}
 for(const url of [origin+'/api/save',origin+'/?code=unsafe',origin+'/?utm_source=chatgpt.com&code=unsafe','https://santacinema.github.io/'])assert.equal(w.fetch(new Request(url)).status,404);
 const tracked=w.fetch(new Request(origin+'/?utm_source=chatgpt.com'));assert.equal(tracked.status,302);assert.equal(tracked.headers.get('Location'),origin+'/');
 assert.equal(w.fetch(new Request(origin+'/',{method:'POST'})).status,404);
 assert.equal(await w.fetch(new Request(origin+'/',{method:'HEAD'})).text(),'');
});

test('full snapshot restore writes only namespaced test data and preserves original saves',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'star-catcher-progress-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,'worker.mjs');execFileSync(process.execPath,[fileURLToPath(new URL('../../../scripts/build-remote-preview-worker.mjs',import.meta.url)),file]);
 const w=(await import(pathToFileURL(file).href)).default;const html=await w.fetch(new Request('https://star-catcher-preview.santacinema.workers.dev/')).text();
 const first=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)][0][1];
 const {readTestProgress}=await import('../test-progress.mjs');const snapshot=readTestProgress({getItem:k=>({'star-catcher-credits-v1':'22','star-catcher-crystals-v1':'2','star-catcher-best':'39','star-catcher-shop-v1':'{"owned":["mint","shadowGhost"],"selected":"shadowGhost"}'})[k]??null});
 const prefix='https-cloud-preview-v1:';
 function run(save){const values=new Map([['star-catcher-credits-v1','900'],[prefix+'star-catcher-credits-v1','17'],[prefix+'star-catcher-crystals-migrated-v1','1'],[prefix+'pending-test-progress',JSON.stringify(save)]]);const window={};vm.runInNewContext(first,{window,localStorage:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)}});return {values,window};}
 const {values,window}=run(snapshot);assert.equal(values.get('star-catcher-credits-v1'),'900');assert.equal(values.get(prefix+'star-catcher-credits-v1'),'22');assert.equal(values.get(prefix+'star-catcher-crystals-v1'),'2');assert.equal(values.get(prefix+'star-catcher-best'),'39');assert.equal(values.get(prefix+'star-catcher-crystals-migrated-v1'),'1');assert.equal(values.has(prefix+'pending-test-progress'),false);assert.match(window.previewRestoreResult,/Полный тестовый прогресс восстановлен/);assert.equal(JSON.parse(values.get(prefix+'restore-backup'))['star-catcher-credits-v1'],'17');
 const owner='remote-smoke-aaaaaaaaaaaaaaaa-b';
 const restored=run({save:snapshot,owner});assert.equal(restored.values.get(prefix+'cloud-progress-owner'),owner);assert.equal(restored.values.get(prefix+'star-catcher-credits-v1'),'22');
 const rejected=run({save:snapshot,owner:'not-a-valid-account'});assert.equal(rejected.values.get(prefix+'cloud-progress-owner'),undefined);assert.equal(rejected.values.get(prefix+'star-catcher-credits-v1'),'17');
 const forged=structuredClone(snapshot);forged.ships.ownedSkins.push('astralTitan');assert.equal(run(forged).values.get(prefix+'star-catcher-credits-v1'),'17');
});
