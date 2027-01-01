// Live sandbox smoke test: disposable headless Yandex profiles, no real OAuth keys or accounts.
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {createInterface} from 'node:readline/promises';
import assert from 'node:assert/strict';
const exe=process.env.YANDEX_BROWSER_PATH||'C:\\Program Files\\Yandex\\YandexBrowser\\Application\\browser.exe';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=20000){const t=Date.now();while(Date.now()-t<ms){try{const v=await fn();if(v)return v}catch{}await sleep(150)}throw Error('Timed out waiting for condition')}
async function browser(origin,label){
 const profile=mkdtempSync(join(tmpdir(),'star-catcher-browser-cloud-'+label+'-'));
 const child=spawn(exe,['--headless=new','--remote-debugging-port=0','--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--mute-audio','--window-size=1280,900','about:blank'],{stdio:'ignore'});
 let ws;const pending=new Map();let seq=0,errors=[],dialogAnswers=[],dialogs=[];
 function call(method,params={}){return new Promise((resolve,reject)=>{let id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method))},10000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}))})}
 async function run(expression){const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text+' '+(r.exceptionDetails.exception?.description||''));return r.result.value;}
 try{const port=await until(()=>Number(readFileSync(join(profile,'DevToolsActivePort'),'utf8').split(/\r?\n/)[0]));const info=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();ws=new WebSocket(info.find(x=>x.type==='page').webSocketDebuggerUrl);await new Promise((ok,fail)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',fail,{once:true});});ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result)}else if(m.method==='Runtime.exceptionThrown'){errors.push('browser runtime exception')}else if(m.method==='Page.javascriptDialogOpening'){dialogs.push(m.params.message);call('Page.handleJavaScriptDialog',{accept:dialogAnswers.length?dialogAnswers.shift():true}).catch(()=>{})}});await call('Page.enable');await call('Runtime.enable');await call('Page.navigate',{url:origin});await until(()=>run("Boolean(document.querySelector('#localCloudPanel'))"));
 return {run,call,errors,dialogs,dialogAnswers,close:async()=>{if(ws?.readyState===1){try{await Promise.race([call('Browser.close'),sleep(1000)])}catch{}ws.close()}else child.kill();await sleep(350);try{rmSync(profile,{recursive:true,force:true})}catch{}}};
 }catch(e){if(ws)ws.close();child.kill();throw e;}
}
const origin='https://star-catcher-preview.santacinema.workers.dev';
const api='https://star-catcher-sandbox-api.santacinema.workers.dev';
const runId='remote-smoke-'+randomBytes(8).toString('hex');
const userA=runId+'-a',userB=runId+'-b';
const codes=Array.from({length:4},()=>randomBytes(32).toString('hex'));
const hash=s=>createHash('sha256').update(s).digest('hex');
const guardOnly=process.argv.includes('--account-guard');
const transferOnly=process.argv.includes('--transfer-only');
if(guardOnly&&transferOnly)throw Error('Choose exactly one focused mode');
const shortSeconds=100;
const marker="sandbox_identity WHERE marker='star-catcher-sandbox-v1'";
async function call(path,code,method='GET'){
 const r=await fetch(api+path,{method,headers:{Origin:origin,...(code?{Authorization:'Bearer '+code}:{})},redirect:'error',cache:'no-store'});
 return {status:r.status,data:await r.json()};
}
const health=await call('/health');assert.equal(health.status,200);assert.equal(health.data.sandbox,true);
assert.equal((await call('/sandbox/test-progress')).status,401);
console.log('SEED_SQL',`INSERT INTO users(id) SELECT '${userA}' FROM ${marker} UNION ALL SELECT '${userB}' FROM ${marker}; INSERT INTO sessions(id,user_id,token_hash,expires_at) ${codes.map((c,i)=>`SELECT '${runId}-${i}','${i<2?userA:userB}','${hash(c)}',unixepoch()+${i===2&&!guardOnly&&!transferOnly?shortSeconds:600} FROM ${marker}`).join(' UNION ALL ')};`);
const rl=createInterface({input:process.stdin,output:process.stdout});const timer=setTimeout(()=>rl.close(),240000).unref();
const answer=await rl.question('Seed only sandbox D1, then type go: ');rl.close();clearTimeout(timer);if(answer.trim()!=='go')throw Error('Cancelled');
let a,b;
const status="document.querySelector('#localCloudPanel [role=status]').textContent";
const waitStatus=(s,re,ms=20000)=>until(async()=>re.test(await s.run(status)),ms);
const click=(s,id)=>s.run(`document.querySelector('[data-cloud=${id}]').click();true`);
const autoOn=s=>s.run("document.querySelector('[data-cloud-auto]').checked");
const enable=s=>s.run("(()=>{const e=document.querySelector('[data-cloud-auto]');if(e.disabled)throw Error('autosave disabled');if(!e.checked)e.click();return e.checked})()");
const snapshot=s=>s.run("window.flushPreviewProgress();readTestProgress(previewStorage)");
async function login(s,code,id){
 await s.run(`document.querySelector('#localCloudPanel').open=true;document.querySelector('#localCloudPanel input[type=password]').value=${JSON.stringify(code)};true`);
 await click(s,'login');await waitStatus(s,new RegExp(id));
}
async function load(s,re){await click(s,'load');await waitStatus(s,re);}
async function manual(s,v){await click(s,'upload');await waitStatus(s,new RegExp('Сохранено в тестовом облаке. Версия '+v+' ·'));}
const cloud=async(code,v)=>{const r=await call('/sandbox/test-progress',code);assert.equal(r.status,200);assert.equal(r.data.version,v);return r.data.save;};
const graphic=(s,q)=>s.run(`document.querySelector('[data-graphics-quality="${q}"]').click();true`);
async function checkAccountGuard(){
 a=await browser(origin,'account-guard');
 await login(a,codes[0],userA);await load(a,/версия 0/);
 await manual(a,1);const original=await cloud(codes[0],1);
 assert.equal(await a.run("previewStorage.getItem('cloud-progress-owner')"),userA);
 await click(a,'logout');await waitStatus(a,/Вы вышли/);
 await login(a,codes[2],userB);await load(a,/версия 0/);
 assert.equal(await a.run("document.querySelector('[data-cloud-auto]').disabled"),true);
 assert.match(await a.run("document.querySelector('[data-cloud-hint]').textContent"),/другого аккаунта/);
 a.dialogAnswers.push(false);await click(a,'upload');
 await until(async()=>a.dialogAnswers.length===0 && await a.run("!document.querySelector('[data-cloud=upload]').disabled"));
 assert.match(a.dialogs.at(-1),/другим игровым аккаунтом/);
 assert.equal(await cloud(codes[3],0),null);
 assert.equal(await a.run("previewStorage.getItem('cloud-progress-owner')"),userA);
 console.log('GUARD_CANCEL_PASS second account remains empty');
 a.dialogAnswers.push(true,true);await manual(a,1);
 assert.equal(a.dialogAnswers.length,0);assert.deepEqual(await cloud(codes[3],1),original);
 assert.equal(await a.run("previewStorage.getItem('cloud-progress-owner')"),userB);
 assert.equal(await autoOn(a),false);
 await click(a,'logout');await waitStatus(a,/Вы вышли/);
 await login(a,codes[1],userA);await load(a,/Версия 1 ·/);
 assert.equal(await a.run("document.querySelector('[data-cloud-auto]').disabled"),true);
 assert.deepEqual(await cloud(codes[1],1),original);
 console.log('GUARD_EQUAL_SNAPSHOT_PASS explicit transfer only');
 await click(a,'restore');
 await until(()=>a.run("document.querySelector('#localCloudPanel [role=status]')?.textContent.includes('восстановлен')"));
 assert.equal(await a.run("previewStorage.getItem('cloud-progress-owner')"),userA);
 await login(a,codes[1],userA);await load(a,/Версия 1 ·/);
 assert.equal(await a.run("document.querySelector('[data-cloud-auto]').disabled"),false);
 assert.equal(await autoOn(a),false);assert.deepEqual(await snapshot(a),original);
 assert.deepEqual(a.errors,[]);
 console.log('GUARD_RESTORE_PASS owner rebound after explicit restore');
}
async function checkTransferOnly(){
 [a,b]=await Promise.all([browser(origin,'transfer-a'),browser(origin,'transfer-b')]);
 await Promise.all([login(a,codes[0],userA),login(b,codes[1],userA)]);
 await Promise.all([load(a,/версия 0/),load(b,/версия 0/)]);
 assert.equal(await autoOn(a),false);assert.equal(await autoOn(b),false);
 // The explicit preview-only test wallet changes only the disposable browser's storage.
 await a.run("document.querySelector('#portableSave').open=true;document.querySelector('#portableWallet').click();true");
 await manual(a,1);const saved=await cloud(codes[1],1);
 assert.equal(saved.currency.credits,1000);assert.equal(saved.currency.crystals,2000);
 assert.deepEqual(saved,await snapshot(a));assert.equal(saved.ships.ownedSkins.includes('astralTitan'),false);
 await load(b,/Версия 1 ·.*звёзды: 1000.*кристаллы: 2000/);assert.equal(await autoOn(b),false);
 await click(b,'restore');
 await until(()=>b.run("document.querySelector('#localCloudPanel [role=status]')?.textContent.includes('восстановлен')"));
 await login(b,codes[1],userA);await load(b,/Версия 1 ·/);assert.deepEqual(await snapshot(b),saved);
 assert.equal(await autoOn(b),false);console.log('TRANSFER_ONLY_RESTORE_PASS version=1 credits=1000 crystals=2000');
 await click(b,'logout');await waitStatus(b,/Вы вышли/);
 await login(b,codes[2],userB);await load(b,/версия 0/);assert.equal(await autoOn(b),false);
 assert.equal(await b.run("document.querySelector('[data-cloud-auto]').disabled"),true);
 assert.equal(await cloud(codes[3],0),null);assert.deepEqual(await cloud(codes[0],1),saved);
 for(const c of [a,b]){
  assert.equal(await c.run(`Object.values(localStorage).concat(Object.values(sessionStorage)).some(v=>${JSON.stringify(codes)}.some(code=>v.includes(code)))`),false);
  assert.deepEqual(c.errors,[]);
 }
 console.log('PASS_LIVE_YANDEX_SYNTHETIC_TRANSFER_ONLY; OTHER_ACCOUNT_EMPTY; NO_AUTOSAVE_OR_TOKEN_PERSISTENCE');
}
try{
 for(let i=0;i<4;i++){const r=await call('/api/me',codes[i]);assert.equal(r.status,200);assert.equal(r.data.user.id,i<2?userA:userB);}
 if(transferOnly){await checkTransferOnly();}else if(guardOnly){await checkAccountGuard();console.log('PASS_ALL_LIVE_YANDEX_ACCOUNT_GUARD');}else{
 [a,b]=await Promise.all([browser(origin,'autosave-a'),browser(origin,'autosave-b')]);
 await Promise.all([login(a,codes[0],userA),login(b,codes[1],userA)]);
 await load(a,/версия 0/);assert.equal(await autoOn(a),false);
 await manual(a,1);const base=await cloud(codes[0],1);assert.ok(base.currency.credits<1000);
 assert.equal(await enable(a),true);
 const started=Date.now();await a.run("document.querySelector('#portableSave').open=true;document.querySelector('#portableWallet').click();true");
 await waitStatus(a,/Сохранено автоматически.*Версия 2 ·/,26000);const elapsed=Date.now()-started;
 const saved=await cloud(codes[1],2);assert.equal(saved.currency.credits,1000);assert.equal(saved.currency.crystals,2000);assert.deepEqual(saved,await snapshot(a));
 console.log('AUTOSAVE_PASS',JSON.stringify({elapsedMs:elapsed,version:2,credits:saved.currency.credits,crystals:saved.currency.crystals}));
 await load(b,/Версия 2 ·.*звёзды: 1000.*кристаллы: 2000/);
 assert.equal(await autoOn(b),false);await click(b,'restore');
 await until(()=>b.run("document.querySelector('#localCloudPanel [role=status]')?.textContent.includes('восстановлен')"));
 await login(b,codes[1],userA);await load(b,/Версия 2 ·/);
 assert.deepEqual(await snapshot(b),saved);console.log('INDEPENDENT_RESTORE_PASS',JSON.stringify({version:2,credits:saved.currency.credits,crystals:saved.currency.crystals}));
 await graphic(b,'balanced');await manual(b,3);const third=await cloud(codes[1],3);assert.equal(third.settings.graphicsQuality,'balanced');
 await graphic(a,'low');await waitStatus(a,/Прогресс изменился на другом устройстве/,26000);
 assert.equal(await autoOn(a),false);assert.deepEqual(await cloud(codes[1],3),third);console.log('CONFLICT_PASS version=3 preserved');
 // Switching to a disposable second account must never carry an auto-write across accounts.
 await click(b,'logout');await waitStatus(b,/Вы вышли/);
 await login(b,codes[2],userB);assert.equal(await autoOn(b),false);await load(b,/версия 0/);
 assert.equal(await b.run("document.querySelector('[data-cloud-auto]').disabled"),true);
 assert.equal(await cloud(codes[3],0),null);console.log('ACCOUNT_ISOLATION_PASS second account empty');
 // Explicit manual save of synthetic data into the second synthetic account only.
 await manual(b,1);assert.equal(await enable(b),true);
 const deadline=Date.now()+shortSeconds*1000+10000;
 while(Date.now()<deadline){
  await sleep(2000);if((await call('/api/me',codes[2])).status===401)break;
 }
 assert.equal((await call('/api/me',codes[2])).status,401);
 await graphic(b,'high');await waitStatus(b,/сессия завершилась|Сеанс завершён/,26000);
 assert.equal(await autoOn(b),false);
 assert.equal(await b.run("document.querySelector('[data-cloud=upload]').disabled"),true);
 assert.equal((await cloud(codes[3],1)).settings.graphicsQuality,'balanced');
 assert.equal((await snapshot(b)).settings.graphicsQuality,'high');
 console.log('EXPIRY_PASS cloud version=1 preserved; local settings preserved');
 for(const browser of [a,b]){
  assert.equal(await browser.run(`Object.values(localStorage).concat(Object.values(sessionStorage)).some(v=>${JSON.stringify(codes)}.some(c=>v.includes(c)))`),false);
  assert.deepEqual(browser.errors,[]);
 }
 console.log('PASS_ALL_LIVE_YANDEX_AUTOSAVE');}
}finally{
 await Promise.allSettled([a?.close(),b?.close()]);
 for(const code of codes)try{await call('/api/logout',code,'POST')}catch{}
}
