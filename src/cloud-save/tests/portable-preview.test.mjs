import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import vm from 'node:vm';
const dir=mkdtempSync(join(tmpdir(),'star-catcher-preview-'));
let html;try{const file=join(dir,'preview.html');execFileSync(process.execPath,[new URL('../../../scripts/build-portable-preview.mjs',import.meta.url).pathname,file]);html=readFileSync(file,'utf8');}finally{rmSync(dir,{recursive:true,force:true});}
const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const prefix='portable-preview-v1:';
const save={schemaVersion:1,progress:{galaxy:{completed:2,selectedWorldId:'first-flight'}},settings:{graphicsQuality:'balanced'},statistics:{bestScore:123}};
function boot(pending){const values=new Map([['star-catcher-best','99999'],[prefix+'star-catcher-best','10'],[prefix+'star-catcher-credits-v1','17']]);if(pending!==undefined)values.set(prefix+'pending-restore',pending);const localStorage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)};const window={};vm.runInNewContext(scripts[0],{window,localStorage});return {values,window};}
test('all five embedded scripts parse and no external script or stylesheet',()=>{assert.equal(scripts.length,5);for(const script of scripts)new vm.Script(script);assert.doesNotMatch(html,/<script\s+src=|rel="stylesheet"\s+href=/);assert.doesNotMatch(scripts[3],/\blocalStorage\b/);});
test('restore only permitted test keys; preserve original and currency',()=>{const {values}=boot(JSON.stringify(save));assert.equal(values.get('star-catcher-best'),'99999');assert.equal(values.get(prefix+'star-catcher-best'),'123');assert.equal(values.get(prefix+'star-catcher-credits-v1'),'17');assert.equal(values.get(prefix+'star-catcher-graphics-v1'),'balanced');assert.equal(JSON.parse(values.get(prefix+'restore-backup'))['star-catcher-best'],'10');assert.equal(values.has(prefix+'pending-restore'),false);});
test('invalid and tampered imports retain prior data',()=>{for(const pending of ['not json',JSON.stringify({...save,wallet:99})]){const {values}=boot(pending);assert.equal(values.get(prefix+'star-catcher-best'),'10');assert.equal(values.get('star-catcher-best'),'99999');assert.equal(values.get(prefix+'star-catcher-credits-v1'),'17');assert.equal(values.has(prefix+'pending-restore'),false);}});
test('fresh launch does not touch stored data',()=>{const {values}=boot();assert.equal(values.size,3);});
