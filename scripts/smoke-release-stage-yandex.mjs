// Live HTTPS smoke against the exact isolated stage. No login, token, or real
// account data. A disposable browser profile plays as a guest only.
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {RELEASE_PROFILES} from '../src/cloud-save/release-profiles.mjs';
const exe=process.env.YANDEX_BROWSER_PATH||'C:\\Program Files\\Yandex\\YandexBrowser\\Application\\browser.exe';
assert.ok(existsSync(exe),'Yandex Browser must be installed');
assert.equal(process.argv.length,3,'Usage: node scripts/smoke-release-stage-yandex.mjs NEW_SCREENSHOT_DIRECTORY');
const shots=resolve(process.argv[2]);mkdirSync(shots,{recursive:false});
const profile=mkdtempSync(join(tmpdir(),'star-catcher-live-stage-yandex-'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=20000){const t=Date.now();while(Date.now()-t<ms){try{const v=await fn();if(v)return v;}catch{}await sleep(100);}throw Error('Timed out waiting for condition');}
let child,ws,seq=0;const pending=new Map(),errors=[];
function call(method,params={}){return new Promise((ok,fail)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);fail(Error('CDP timeout '+method));},10000);pending.set(id,{ok,fail,timer});ws.send(JSON.stringify({id,method,params}));});}
async function run(expression){const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;}
async function screenshot(name){const {data}=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(join(shots,name+'.png'),Buffer.from(data,'base64'));}
try{
  child=spawn(exe,['--headless=new','--remote-debugging-port=0','--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--disable-background-networking','--mute-audio','--window-size=1280,900','about:blank'],{stdio:'ignore'});
  const port=await until(()=>Number(readFileSync(join(profile,'DevToolsActivePort'),'utf8').split(/\r?\n/)[0]));
  const list=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();ws=new WebSocket(list.find(x=>x.type==='page').webSocketDebuggerUrl);
  await new Promise((ok,fail)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',fail,{once:true});});
  ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);clearTimeout(p.timer);m.error?p.fail(Error(JSON.stringify(m.error))):p.ok(m.result);}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);});
  await call('Page.enable');await call('Runtime.enable');
  await call('Page.navigate',{url:RELEASE_PROFILES.preview.app});
  await until(()=>run("!!document.querySelector('#releaseAccountTrigger')&&!document.querySelector('#releaseAccountTrigger').hidden"));
  assert.equal(await run('location.origin+location.pathname'),RELEASE_PROFILES.preview.app);
  assert.equal(await run("document.querySelector('#premiumTitanTestSelect').disabled"),true);
  assert.equal(await run("localStorage.getItem('star-catcher-release-progress-owner-v1')"),null);
  await run("document.querySelector('#releaseAccountTrigger').click()");
  await until(()=>run("document.querySelector('#releaseAccountStatus').textContent.includes('Вход пока недоступен')"));
  assert.equal(await run("document.querySelector('[data-account-action=yandex]').disabled&&document.querySelector('[data-account-action=google]').disabled"),true);
  assert.equal(await run("document.querySelector('[data-account-view=profile]').hidden"),true);
  await screenshot('live-profile-providers-disabled');
  await run("document.querySelector('[data-account-view=guest] button[data-account-action=close]').click()");
  await until(()=>run("!document.querySelector('#releaseAccountDialog').open"));
  await run("document.querySelector('#menuPlay').click()");
  await until(()=>run("!!document.querySelector('[data-world-id=first-flight]:not([disabled])')"));
  await run("document.querySelector('[data-world-id=first-flight]:not([disabled])').click()");
  await until(()=>run("!!document.querySelector('[data-launch-level=\"1\"]:not([disabled])')"));
  await run("document.querySelector('[data-launch-level=\"1\"]:not([disabled])').click()");
  await until(()=>run("!document.querySelector('#gamePanel').hidden"));
  await sleep(3500);
  assert.equal(await run("document.body.classList.contains('menu-active')"),false);
  assert.equal(await run("localStorage.getItem('star-catcher-release-progress-owner-v1')"),null);
  await screenshot('live-guest-game');
  assert.deepEqual(errors,[]);
  console.log('PASS_LIVE_STAGE_YANDEX',JSON.stringify({host:RELEASE_PROFILES.preview.app,providersDisabled:true,guestGameStarted:true,titanTestDisabled:true,ownerAbsent:true,runtimeErrors:errors.length,shots}));
}catch(e){if(ws?.readyState===1)try{console.error('STAGE_DIAG',await run("({url:location.href,status:document.querySelector('#releaseAccountStatus')?.textContent,title:document.title})"),errors);}catch{}throw e;}
finally{if(ws?.readyState===1){try{await Promise.race([call('Browser.close'),sleep(1000)]);}catch{}ws.close();}else child?.kill();await sleep(250);try{rmSync(profile,{recursive:true,force:true});}catch{}}
