import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
test('preview upload button flushes private game state before both PUT modes',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'panel-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,'preview.html');
 execFileSync(process.execPath,[fileURLToPath(new URL('../../../scripts/build-portable-preview.mjs',import.meta.url)),file,'--remote-cloud']);
 const scripts=[...readFileSync(file,'utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
 const fields={},values=new Map(),calls=[];
 const panel={querySelector:k=>fields[k]??={}};
 const ctx=vm.createContext({crypto,location:{hash:''},document:{querySelector:()=>panel},window:{confirm:()=>true,setInterval:()=>{},addEventListener:()=>{}},localStorage:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)},createRemotePreviewSession:()=>({account:()=>'remote-smoke-aaaaaaaaaaaaaaaa-a',providers:async()=>true,request:async(path,o)=>{
 if(o.method==='GET')return Response.json({ok:true,version:0,save:null});
 const body=JSON.parse(o.body);calls.push({path,body});return Response.json({ok:true,version:1,clientSaveId:body.clientSaveId});
 }})});
 vm.runInContext(scripts[0],ctx);
 const bridge=scripts[3].split('\n').find(l=>l.startsWith('window.flushPreviewProgress='));
 vm.runInContext('(()=>{function flushBestSave(){previewStorage.setItem("star-catcher-best","39")} function flushShopSave(){previewStorage.setItem("star-catcher-credits-v1","22")} function flushAchievementSave(){} function saveStoreData(){} '+bridge+'})()',ctx);
 vm.runInContext(scripts[6],ctx);
 for(const full of [false,true]){
 const box=fields['[data-cloud-full]'];box.checked=full;box.onchange();
 await fields['[data-cloud=load]'].onclick();await fields['[data-cloud=upload]'].onclick();
 assert.equal(calls.at(-1)?.path,full?'/sandbox/test-progress':'/api/save');
 assert.equal(calls.at(-1).body.save.statistics.bestScore,39);
 assert.equal(calls.at(-1).body.save.currency?.credits,full?22:undefined);
 }
});
test('autosave requires agreement, pauses on conflict/expiry and cannot overwrite a higher record',async()=>{
 const fields={},panel={querySelector:k=>fields[k]??={}};const owners=new Map();
 let active=false,local=679,version=2,cloud=679,writes=0,tick,storage;
 const save=n=>({progress:{galaxy:{completed:7}},statistics:{bestScore:n},settings:{graphicsQuality:'auto'},currency:{credits:276,crystals:38},achievements:{unlocked:[]}});
 const sync={load:async()=>({version,save:save(cloud)}),upload:async(s,v)=>{writes++;if(v!==version)return {conflict:true};cloud=s.statistics.bestScore;return {version:++version}}};
 const ctx=vm.createContext({document:{querySelector:()=>panel},location:{hash:''},previewStorage:{getItem:k=>owners.get(k)??null,setItem:(k,v)=>owners.set(k,v)},window:{confirm:()=>true,flushPreviewProgress(){},setInterval:fn=>tick=fn,addEventListener:(key,fn)=>{if(key==='storage')storage=fn}},createLocalCloudSession:()=>({account:()=>active?'remote-smoke-aaaaaaaaaaaaaaaa-a':null,providers:async()=>true,login:async()=>active=true}),createSafeSync:()=>sync,createTestProgressSync:()=>sync,readTestProgress:()=>save(local)});
 vm.runInContext(readFileSync(new URL('../../../scripts/local-cloud-panel.js',import.meta.url),'utf8'),ctx);
 const auto=fields['[data-cloud-auto]'],click=name=>fields['[data-cloud='+name+']'].onclick();
 fields['[data-cloud-full]'].onchange();assert.match(fields['[role=status]'].textContent,/войдите/);
 fields['input[type=password]'].value='test';await click('login');await click('load');assert.equal(auto.disabled,false);
 await tick();assert.equal(writes,0);auto.checked=true;auto.onchange();await tick();assert.equal(writes,0);
 local=700;await tick();assert.equal(cloud,700);assert.equal(version,3);
 version++;local=720;await tick();assert.equal(auto.checked,false);assert.equal(cloud,700);await tick();assert.equal(writes,2);
 local=0;await click('load');assert.equal(auto.disabled,true);await click('upload');assert.equal(writes,2);
 local=700;await click('load');auto.checked=true;storage({key:'https-cloud-preview-v1:star-catcher-best'});assert.equal(auto.checked,false);
 await click('load');auto.checked=true;active=false;await tick();assert.equal(auto.checked,false);assert.match(fields['[role=status]'].textContent,/Сеанс завершён/);
});
for(const provider of ['yandex','google']) test(`${provider} return checks cloud once without enabling writes, expiry stays provider-neutral`,async()=>{
 const fields={},panel={querySelector:k=>fields[k]??={}};
 let active=false,reads=0,tick;
 const session={account:()=>active,expiresAt:()=>active?Date.now()+900000:null,providers:async()=>true,exchangeFromLocation:async()=>active=true};
 const ctx=vm.createContext({document:{querySelector:()=>panel},location:{hash:provider==='google'?'#google_ticket=example':'#auth_ticket=example'},window:{setInterval:fn=>tick=fn,addEventListener(){}},createLocalCloudSession:()=>session,createSafeSync:()=>({}),createTestProgressSync:()=>({load:async()=>{reads++;return {version:0,save:null}}})});
 vm.runInContext(readFileSync(new URL('../../../scripts/local-cloud-panel.js',import.meta.url),'utf8'),ctx);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(reads,1);assert.equal(fields['[data-cloud-auto]'].checked,false);
 assert.match(fields['[data-cloud-clock]'].textContent,/вход до/);
 assert.match(fields['[role=status]'].textContent,/версия 0/);
 active=false;await tick();assert.match(fields['[data-cloud-clock]'].textContent,/Сеанс завершён/);
 assert.match(fields['[role=status]'].textContent,/Войдите снова выбранным способом/);
 assert.doesNotMatch(fields['[role=status]'].textContent,/Яндекс ID/);
 assert.equal(fields['[data-cloud=upload]'].disabled,true);
});
test('switching account requires a deliberate transfer even when cloud and local match',async()=>{
 const fields={},panel={querySelector:k=>fields[k]??={}};
 const accountA='remote-smoke-aaaaaaaaaaaaaaaa-a',accountB='remote-smoke-aaaaaaaaaaaaaaaa-b';
 let account=accountB,writes=0,allowTransfer=false,prompts=[];
 const owners=new Map([['cloud-progress-owner',accountA]]);
 const save={progress:{galaxy:{completed:7}},statistics:{bestScore:679},settings:{graphicsQuality:'auto'},currency:{credits:276,crystals:38},achievements:{unlocked:[]}};
 const storage={getItem:k=>owners.get(k)??null,setItem:(k,v)=>owners.set(k,v)};
 const sync={load:async()=>({version:2,save}),upload:async()=>{writes++;return {version:3}}};
 const ctx=vm.createContext({document:{querySelector:()=>panel},location:{hash:''},previewStorage:storage,window:{confirm:text=>{prompts.push(text);return allowTransfer},flushPreviewProgress(){},setInterval(){},addEventListener(){}},createLocalCloudSession:()=>({account:()=>account,providers:async()=>true}),createSafeSync:()=>sync,createTestProgressSync:()=>sync,readTestProgress:()=>save});
 vm.runInContext(readFileSync(new URL('../../../scripts/local-cloud-panel.js',import.meta.url),'utf8'),ctx);
 await fields['[data-cloud=load]'].onclick();
 const auto=fields['[data-cloud-auto]'];
 assert.equal(auto.disabled,true);assert.match(fields['[data-cloud-hint]'].textContent,/другого аккаунта/);
 auto.checked=true;auto.onchange();assert.equal(auto.checked,false);
 await fields['[data-cloud=upload]'].onclick();assert.equal(writes,0);assert.equal(owners.get('cloud-progress-owner'),accountA);assert.match(prompts[0],/другим игровым аккаунтом/);
 allowTransfer=true;await fields['[data-cloud=upload]'].onclick();assert.equal(writes,1);assert.equal(owners.get('cloud-progress-owner'),accountB);assert.equal(auto.checked,false);assert.equal(auto.disabled,false);
 account=accountA;await fields['[data-cloud=load]'].onclick();assert.equal(auto.disabled,true);
});
test('choosing another Yandex account must confirm, flush, stop and revoke the current session',async()=>{
 const fields={},panel={querySelector:k=>fields[k]??={}};
 let account='remote-smoke-aaaaaaaaaaaaaaaa-a',allow=false;
 const calls=[];
 const session={account:()=>account,providers:async()=>true,logout:async()=>{calls.push('logout');account=null;},startYandex:async(_w,{choose})=>{assert.equal(choose,true);calls.push('choose');}};
 const ctx=vm.createContext({document:{querySelector:()=>panel},location:{hash:''},previewStorage:{getItem:()=>null},window:{confirm:()=>allow,flushPreviewProgress(){calls.push('flush')},setInterval(){},addEventListener(){}},createLocalCloudSession:()=>session,createSafeSync:()=>({}),createTestProgressSync:()=>({})});
 vm.runInContext(readFileSync(new URL('../../../scripts/local-cloud-panel.js',import.meta.url),'utf8'),ctx);
 await new Promise(resolve=>setImmediate(resolve));
 await fields['[data-cloud=yandex-choose]'].onclick();assert.deepEqual(calls,[]);
 allow=true;await fields['[data-cloud=yandex-choose]'].onclick();assert.deepEqual(calls,['flush','logout','choose']);assert.equal(fields['[data-cloud-auto]'].checked,false);
});
test('Google button remains hidden until isolated API reports ready; starts only when signed out',async()=>{
 for(const ready of [false,true]){
  const fields={},panel={querySelector:k=>fields[k]??={style:{}}};let starts=0,active=false;
  const session={account:()=>active?'google-user':null,providerAvailability:async()=>({yandex:true,google:ready}),startGoogle:async()=>{starts++;}};
  const ctx=vm.createContext({document:{querySelector:()=>panel},location:{hash:''},previewStorage:{getItem:()=>null},window:{setInterval(){},addEventListener(){}},createLocalCloudSession:()=>session,createSafeSync:()=>({}),createTestProgressSync:()=>({})});
  vm.runInContext(readFileSync(new URL('../../../scripts/local-cloud-panel.js',import.meta.url),'utf8'),ctx);
  await new Promise(resolve=>setImmediate(resolve));
  const button=fields['[data-cloud=google]'];assert.equal(button.hidden,!ready);assert.equal(button.disabled,!ready);
  await button.onclick();assert.equal(starts,ready?1:0);
  active=true;await button.onclick();assert.equal(starts,ready?1:0);
 }
});
