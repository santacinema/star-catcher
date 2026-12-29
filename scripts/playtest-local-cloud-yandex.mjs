import {mkdtempSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {createLocalCloudPreview} from './run-local-cloud-preview.mjs';
const exe=process.env.YANDEX_BROWSER_PATH||'C:\\Program Files\\Yandex\\YandexBrowser\\Application\\browser.exe';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=20000){const t=Date.now();while(Date.now()-t<ms){try{const v=await fn();if(v)return v}catch{}await sleep(150)}throw Error('Timed out waiting for condition')}
async function browser(origin,label){
 const profile=mkdtempSync(join(tmpdir(),'star-catcher-browser-cloud-'+label+'-'));
 const child=spawn(exe,['--headless=new','--remote-debugging-port=0','--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--mute-audio','--window-size=1280,900','about:blank'],{stdio:'ignore'});
 let ws;const pending=new Map();let seq=0,errors=[];
 function call(method,params={}){return new Promise((resolve,reject)=>{let id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method))},10000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}))})}
 async function run(expression){const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text+' '+(r.exceptionDetails.exception?.description||''));return r.result.value;}
 try{const port=await until(()=>Number(readFileSync(join(profile,'DevToolsActivePort'),'utf8').split(/\r?\n/)[0]));const info=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();ws=new WebSocket(info.find(x=>x.type==='page').webSocketDebuggerUrl);await new Promise((ok,fail)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',fail,{once:true});});ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result)}else if(m.method==='Runtime.exceptionThrown'){errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text)}else if(m.method==='Page.javascriptDialogOpening'){call('Page.handleJavaScriptDialog',{accept:true}).catch(()=>{})}});await call('Page.enable');await call('Runtime.enable');await call('Page.navigate',{url:origin});await until(()=>run("Boolean(document.querySelector('#localCloudPanel'))"));
 return {run,call,errors,close:async()=>{if(ws?.readyState===1){try{await Promise.race([call('Browser.close'),sleep(1000)])}catch{}ws.close()}else child.kill()}};
 }catch(e){if(ws)ws.close();child.kill();throw e;}
}
const preview=await createLocalCloudPreview();let a,b;
const status="document.querySelector('#localCloudPanel [role=status]').textContent";
const click=(s,id)=>s.run(`document.querySelector('[data-cloud=${id}]').click();true`);
async function login(s,code){await s.run(`document.querySelector('#localCloudPanel').open=true;document.querySelector('#localCloudPanel input').value=${JSON.stringify(code)};true`);await click(s,'login');await until(async()=>String(await s.run(status)).includes('preview-player-a'));}
try{
 a=await browser(preview.origin,'pc');await a.run("localStorage.setItem('loopback-cloud-preview-v1:pending-restore',JSON.stringify({schemaVersion:1,progress:{galaxy:{completed:2,selectedWorldId:'first-flight'}},settings:{graphicsQuality:'balanced'},statistics:{bestScore:321}}));true");await a.call('Page.reload');await until(()=>a.run("document.querySelector('#best')?.textContent==='321'"));await login(a,preview.codes.pc);await click(a,'load');await until(async()=>String(await a.run(status)).includes('версия 0'));await click(a,'upload');await until(async()=>String(await a.run(status)).includes('Версия 1'));
 console.log('PC_UI',await a.run(status));b=await browser(preview.origin,'second');await login(b,preview.codes.phone);await click(b,'load');await until(async()=>String(await b.run(status)).includes('321'));console.log('SECOND_UI',await b.run(status));await click(b,'restore');await until(()=>b.run("document.querySelector('#best')?.textContent==='321'"));console.log('RESTORED_BEST',await b.run("document.querySelector('#best').textContent"));
 const tokensPersist=await a.run(`Object.values(localStorage).some(v=>v.includes(${JSON.stringify(preview.codes.pc)}))||Object.values(sessionStorage).some(v=>v.includes(${JSON.stringify(preview.codes.pc)}))`);if(tokensPersist)throw Error('Token persisted');if(a.errors.length||b.errors.length)throw Error(JSON.stringify([...a.errors,...b.errors]));console.log('PASS_YANDEX_CLOUD_UI');
}catch(e){if(a)console.log('PC_DIAG',await a.run(`({best:document.querySelector('#best')?.textContent,status:document.querySelector('#localCloudPanel [role=status]')?.textContent})`),a.errors);if(b)console.log('SECOND_DIAG',await b.run(`({best:document.querySelector('#best')?.textContent,status:document.querySelector('#localCloudPanel [role=status]')?.textContent})`),b.errors);throw e;}finally{await b?.close();await a?.close();await preview.close();}
