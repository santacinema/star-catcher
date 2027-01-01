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
 const ctx=vm.createContext({crypto,location:{hash:''},document:{querySelector:()=>panel},window:{confirm:()=>true,setInterval:()=>{},addEventListener:()=>{}},localStorage:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)},createRemotePreviewSession:()=>({account:()=>true,providers:async()=>true,request:async(path,o)=>{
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
 const fields={},panel={querySelector:k=>fields[k]??={}};
 let active=false,local=679,version=2,cloud=679,writes=0,tick,storage;
 const save=n=>({progress:{galaxy:{completed:7}},statistics:{bestScore:n},settings:{graphicsQuality:'auto'},currency:{credits:276,crystals:38},achievements:{unlocked:[]}});
 const sync={load:async()=>({version,save:save(cloud)}),upload:async(s,v)=>{writes++;if(v!==version)return {conflict:true};cloud=s.statistics.bestScore;return {version:++version}}};
 const ctx=vm.createContext({document:{querySelector:()=>panel},location:{hash:''},previewStorage:{},window:{confirm:()=>true,flushPreviewProgress(){},setInterval:fn=>tick=fn,addEventListener:(key,fn)=>storage=fn},createLocalCloudSession:()=>({account:()=>active,providers:async()=>true,login:async()=>active=true}),createSafeSync:()=>sync,createTestProgressSync:()=>sync,readTestProgress:()=>save(local)});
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
test('Yandex return checks cloud once without enabling writes, expiry stays visible',async()=>{
 const fields={},panel={querySelector:k=>fields[k]??={}};
 let active=false,reads=0,tick;
 const session={account:()=>active,expiresAt:()=>active?Date.now()+900000:null,providers:async()=>true,exchangeFromLocation:async()=>active=true};
 const ctx=vm.createContext({document:{querySelector:()=>panel},location:{hash:'#auth_ticket=example'},window:{setInterval:fn=>tick=fn,addEventListener(){}},createLocalCloudSession:()=>session,createSafeSync:()=>({}),createTestProgressSync:()=>({load:async()=>{reads++;return {version:0,save:null}}})});
 vm.runInContext(readFileSync(new URL('../../../scripts/local-cloud-panel.js',import.meta.url),'utf8'),ctx);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(reads,1);assert.equal(fields['[data-cloud-auto]'].checked,false);
 assert.match(fields['[data-cloud-clock]'].textContent,/вход до/);
 assert.match(fields['[role=status]'].textContent,/версия 0/);
 active=false;await tick();assert.match(fields['[data-cloud-clock]'].textContent,/Сеанс завершён/);
 assert.equal(fields['[data-cloud=upload]'].disabled,true);
});
