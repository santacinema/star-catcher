// Local-only browser test. The test driver is served by this ephemeral server,
// never copied into the release bundle. No Internet OAuth and no real accounts.
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,existsSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve,extname} from 'node:path';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {buildReleasePreview} from './build-release-preview.mjs';
const exe=process.env.YANDEX_BROWSER_PATH||'C:\\Program Files\\Yandex\\YandexBrowser\\Application\\browser.exe';
assert.ok(existsSync(exe),'Yandex Browser must be installed');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=15000){const t=Date.now();while(Date.now()-t<ms){try{const v=await fn();if(v)return v;}catch{}await sleep(100);}throw Error('Timed out waiting for condition');}
const workspace=mkdtempSync(join(tmpdir(),'star-catcher-release-ui-fixture-'));
const app=await buildReleasePreview({outDir:join(workspace,'build')});
const screenshots=process.argv[2]?resolve(process.argv[2]):join(workspace,'screenshots');
mkdirSync(screenshots,{recursive:false});
const driver=`
import {mountReleaseAccountUI} from './src/cloud-save/ui/account-ui.mjs';
const key='release-ui-fixture-provider',accountId='12345678-1234-4234-8234-123456789abc';
let account=null,mode='ok',loads=0,starts=0;
const client={
 account:()=>account,
 async providerAvailability(){if(mode==='offline')throw Error('fixture offline');return {yandex:true,google:mode!=='google-disabled'}},
 async start(provider){starts++;sessionStorage.setItem(key,provider);location.assign('/star-catcher/?fixture-return=1#'+(provider==='google'?'google_ticket':'auth_ticket')+'=fixture');},
 async exchangeFromLocation(){const p=sessionStorage.getItem(key);sessionStorage.removeItem(key);history.replaceState(null,'','/star-catcher/');if(!p)throw Error('fixture cancelled');account=accountId;return true;},
 sync(){return {account,async load(){loads++;if(mode==='empty')return {version:0,save:null};if(mode==='fail')throw Error('fixture failed');return {version:2,save:{schemaVersion:1,progress:{galaxy:{completed:4,selectedWorldId:'ice-abyss'}},settings:{graphicsQuality:'high'},statistics:{bestScore:456}}};},async upload(){throw Error('write forbidden')}}},
 async logout(){account=null;}
};
window.__uiFixture={setMode:v=>{mode=v;},expire:()=>{account=null;window.dispatchEvent(new Event('focus'));},counts:()=>({loads,starts})};
mountReleaseAccountUI({client});
`;
const files=new Set(['index.html','world-catalog.js','progression.js','favicon.svg','src/cloud-save/release-account-client.mjs','src/cloud-save/release-profiles.mjs','src/cloud-save/safe-sync.mjs','src/cloud-save/ui/account-ui.mjs','src/cloud-save/ui/bootstrap.mjs','src/cloud-save/ui/panel.css']);
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml'};
const server=createServer((req,res)=>{
  const u=new URL(req.url,'http://127.0.0.1');
  if(!u.pathname.startsWith('/star-catcher/')){res.writeHead(404).end();return;}
  const path=u.pathname.slice('/star-catcher/'.length)||'index.html';
  if(path==='test-driver.mjs'){res.setHeader('Content-Type',mime['.mjs']);res.end(driver);return;}
  if(!files.has(path)){res.writeHead(404).end();return;}
  res.setHeader('Content-Type',mime[extname(path)]);res.setHeader('Cache-Control','no-store');
  let content=readFileSync(join(app,path));
  if(path==='index.html'&&!u.searchParams.has('plain'))content=content.toString('utf8').replace('</body>','<script type="module" src="test-driver.mjs"></script></body>');
  res.end(content);
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const origin='http://127.0.0.1:'+server.address().port+'/star-catcher/';
const profile=mkdtempSync(join(tmpdir(),'star-catcher-account-ui-browser-'));
let child,ws,seq=0;const pending=new Map(),errors=[];
function call(method,params={}){return new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method));},10000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));});}
async function run(expression){const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;}
const click=selector=>run(`document.querySelector(${JSON.stringify(selector)}).click()`);
const status=()=>run("document.querySelector('#releaseAccountStatus').textContent");
async function screenshot(name){const {data}=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(join(screenshots,name+'.png'),Buffer.from(data,'base64'));}
const visible=(selector)=>run(`!document.querySelector(${JSON.stringify(selector)}).hidden`);
async function waitReady(){await until(()=>run("!!window.__uiFixture && !document.querySelector('#releaseAccountTrigger').hidden"));}
const guest='[data-account-view=guest]',signed='[data-account-view=profile]',action=p=>'[data-account-action='+p+']';
try{
  child=spawn(exe,['--headless=new','--remote-debugging-port=0','--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--disable-background-networking','--mute-audio','--window-size=1280,900','about:blank'],{stdio:'ignore'});
  const port=await until(()=>Number(readFileSync(join(profile,'DevToolsActivePort'),'utf8').split(/\r?\n/)[0]));
  const info=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();ws=new WebSocket(info.find(x=>x.type==='page').webSocketDebuggerUrl);
  await new Promise((ok,fail)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',fail,{once:true});});
  ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);});
  await call('Page.enable');await call('Runtime.enable');
  await call('Page.navigate',{url:origin+'?plain=1'});
  await until(()=>run("document.readyState==='complete'&&!!document.querySelector('#releaseAccountTrigger')"));
  assert.equal(await visible('#releaseAccountTrigger'),false);assert.equal(await run("document.querySelector('#premiumTitanTestSelect').disabled"),true);
  // Seed the next document before game initialization, not the current page:
  // the existing game flushes its in-memory record at pagehide.
  const seeded=await call('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('star-catcher-galaxy-v1','{\"completed\":5,\"selectedWorldId\":\"comet-belt\"}');localStorage.setItem('star-catcher-best','789');localStorage.setItem('star-catcher-graphics-v1','balanced');localStorage.setItem('star-catcher-credits-v1','112')"});
  await call('Page.navigate',{url:origin});await waitReady();await call('Page.removeScriptToEvaluateOnNewDocument',{identifier:seeded.identifier});await click('#releaseAccountTrigger');
  await until(()=>run("!document.querySelector('[data-account-action=yandex]').disabled"));
  assert.equal(await visible(guest),true);assert.equal(await visible(signed),false);
  assert.equal(await run("document.activeElement.dataset.accountAction"),'close');await screenshot('desktop-guest');
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
  await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
  await until(()=>run("!document.querySelector('#releaseAccountDialog').open"));
  assert.equal(await run("document.activeElement.id"),'releaseAccountTrigger');
  await click('#releaseAccountTrigger');await until(()=>run("!document.querySelector('[data-account-action=yandex]').disabled"));
  await click(action('yandex'));
  await until(()=>run("window.__uiFixture&&!document.querySelector('[data-account-view=profile]').hidden&&document.querySelector('#releaseAccountDialog').open"));
  assert.match(await status(),/Вход выполнен/);assert.equal(await run("location.hash"),'');
  const before=await run("JSON.stringify(Object.fromEntries(['star-catcher-galaxy-v1','star-catcher-best','star-catcher-graphics-v1','star-catcher-credits-v1'].map(k=>[k,localStorage.getItem(k)])))");
  await click(action('load'));await until(()=>visible('#releaseAccountSnapshots'));
  assert.match(await run("document.querySelector('#releaseAccountLocal').textContent"),/5 из 8.*789/);
  assert.match(await run("document.querySelector('#releaseAccountCloud').textContent"),/4 из 8.*456/);
  assert.equal(await run("JSON.stringify(Object.fromEntries(['star-catcher-galaxy-v1','star-catcher-best','star-catcher-graphics-v1','star-catcher-credits-v1'].map(k=>[k,localStorage.getItem(k)])))"),before);
  await screenshot('desktop-profile');
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  assert.equal(await run("(()=>{const d=document.querySelector('#releaseAccountDialog'),r=d.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&d.scrollWidth<=d.clientWidth+1})()"),true);
  await screenshot('mobile-profile');
  await run("window.__uiFixture.setMode('empty')");await click(action('load'));await until(async()=>String(await status()).includes('нет прогресса'));assert.match(await run("document.querySelector('#releaseAccountCloud').textContent"),/Сохранения ещё нет/);
  await run("window.__uiFixture.setMode('fail')");await click(action('load'));await until(async()=>String(await status()).includes('Не удалось прочитать'));assert.equal(await visible('#releaseAccountSnapshots'),false);
  await click(action('logout'));await until(()=>run("!document.querySelector('[data-account-view=guest]').hidden&&!document.querySelector('[data-account-action=google]').disabled"));
  await screenshot('mobile-guest');
  await click(action('google'));await until(()=>run("window.__uiFixture&&!document.querySelector('[data-account-view=profile]').hidden"));
  await run('window.__uiFixture.expire()');await until(()=>visible(guest));assert.equal(await visible('#releaseAccountSnapshots'),false);assert.match(await status(),/Сеанс завершён/);
  await click(action('close'));await run("window.__uiFixture.setMode('offline')");await click('#releaseAccountTrigger');await until(async()=>String(await status()).includes('Не удалось проверить'));
  assert.equal(await run("document.querySelector('[data-account-action=yandex]').disabled&&document.querySelector('[data-account-action=google]').disabled"),true);
  await run("window.__uiFixture.setMode('google-disabled')");await click(action('retry'));await until(()=>run("!document.querySelector('[data-account-action=yandex]').disabled"));
  assert.equal(await run("document.querySelector('[data-account-action=google]').disabled"),true);assert.deepEqual(errors,[]);
  console.log('PASS_RELEASE_UI',JSON.stringify({defaultHidden:true,testTitanDisabled:true,yandexMock:true,googleMock:true,readOnly:true,empty:true,networkFailure:true,expiry:true,logout:true,keyboardEscape:true,mobile390:true,runtimeErrors:errors.length,screenshots}));
}catch(e){if(ws?.readyState===1){try{console.error('UI_DIAG',await run("({url:location.href,ready:document.readyState,status:document.querySelector('#releaseAccountStatus')?.textContent,dialog:document.querySelector('#releaseAccountDialog')?.open})"),errors);}catch{}}throw e;}
finally{if(ws?.readyState===1){try{await Promise.race([call('Browser.close'),sleep(1000)]);}catch{}ws.close();}else child?.kill();
  await new Promise(r=>server.close(r));await sleep(250);try{rmSync(profile,{recursive:true,force:true});}catch{}if(process.argv[2])try{rmSync(workspace,{recursive:true,force:true});}catch{}}
