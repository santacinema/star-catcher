// Local-only browser test. The test driver is served by this ephemeral server,
// never copied into the release bundle. No Internet OAuth and no real accounts.
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,copyFileSync,rmSync,existsSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve,extname} from 'node:path';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {buildReleasePreview} from './build-release-preview.mjs';
import {createEarnedEconomyCandidate} from '../worker/release/release-earned-economy.mjs';
import {RULESET,freshCarry,replayStage} from '../src/cloud-save/release-run-replay.mjs';
const replayTest=process.argv[3]==='--replay-proof';
const earnedTest=process.argv[3]==='--earned-wallet';
const exe=process.env.YANDEX_BROWSER_PATH||'C:\\Program Files\\Yandex\\YandexBrowser\\Application\\browser.exe';
assert.ok(existsSync(exe),'Yandex Browser must be installed');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=15000){const t=Date.now();while(Date.now()-t<ms){try{const v=await fn();if(v)return v;}catch{}await sleep(100);}throw Error('Timed out waiting for condition');}
const workspace=mkdtempSync(join(tmpdir(),'star-catcher-release-ui-fixture-'));
const app=await buildReleasePreview({outDir:join(workspace,'build'),earnedWalletCandidate:earnedTest});
const screenshots=process.argv[2]?resolve(process.argv[2]):join(workspace,'screenshots');
mkdirSync(screenshots,{recursive:false});
const A='12345678-1234-4234-8234-123456789abc',B='12345678-1234-4234-8234-123456789def';
const cloud=new Map([[A,{version:2,save:{schemaVersion:2,progress:{galaxy:{completed:4,selectedWorldId:'ice-abyss'}},settings:{graphicsQuality:'high'},statistics:{bestScore:456,achievements:{unlocked:['first','gold'],crystals:7,gold:5}}}}]]);
let uploads=[];
const earned=createEarnedEconomyCandidate();if(earnedTest){earned.beginVerifiedRun(A,{runId:'fund',baseVersion:0});earned.finishVerifiedRun(A,{runId:'fund',credits:250,crystals:300});}
const driver=`
import {mountReleaseAccountUI} from './src/cloud-save/ui/account-ui.mjs';
const key='release-ui-fixture-provider',accountId='12345678-1234-4234-8234-123456789abc';
let account=null,mode='ok',loads=0,starts=0;
const client={
 account:()=>account,
 async providerAvailability(){if(mode==='offline')throw Error('fixture offline');return {yandex:true,google:mode!=='google-disabled'}},
 async start(provider){starts++;sessionStorage.setItem(key,provider);location.assign('/star-catcher/?fixture-return=1#'+(provider==='google'?'google_ticket':'auth_ticket')+'=fixture');},
 async exchangeFromLocation(){const p=sessionStorage.getItem(key);sessionStorage.removeItem(key);history.replaceState(null,'','/star-catcher/');if(!p)throw Error('fixture cancelled');account=p==='yandex'?accountId:'12345678-1234-4234-8234-123456789def';return true;},
 sync(){const a=account;return {account:a,async load(){loads++;if(mode==='empty')return {version:0,save:null};if(mode==='fail')throw Error('fixture failed');const r=await fetch('/star-catcher/fixture-save?account='+a);return r.json();},async upload(save,version){const r=await fetch('/star-catcher/fixture-save?account='+a,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({save,version})});return r.json();}}},
 async logout(){account=null;}
};
window.__uiFixture={setMode:v=>{mode=v;},expire:()=>{account=null;window.dispatchEvent(new Event('focus'));},counts:()=>({loads,starts})};
const bridge=await window.__releaseGameReady;
if(bridge)mountReleaseAccountUI({client,bridge});
`;
const files=new Set(['index.html','world-catalog.js','progression.js','favicon.svg','src/cloud-save/release-account-client.mjs','src/cloud-save/release-earned-economy-client.mjs','src/cloud-save/release-earned-wallet-controller.mjs','src/cloud-save/release-profiles.mjs','src/cloud-save/safe-sync.mjs','src/cloud-save/release-progress.mjs','src/cloud-save/ui/account-ui.mjs','src/cloud-save/ui/bootstrap.mjs','src/cloud-save/ui/panel.css']);
if(replayTest)for(const p of ['src/cloud-save/release-run-replay.mjs','src/cloud-save/release-run-recorder.mjs']){files.add(p);copyFileSync(new URL('../'+p,import.meta.url),join(app,p));}
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{
  const u=new URL(req.url,'http://127.0.0.1');
  if(!u.pathname.startsWith('/star-catcher/')){res.writeHead(404).end();return;}
  const path=u.pathname.slice('/star-catcher/'.length)||'index.html';
  if(earnedTest&&path==='fixture-earned'){
    const a=u.searchParams.get('account');if(![A,B].includes(a)){res.writeHead(400).end();return;}
    res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');
    if(req.method==='GET'){res.end(JSON.stringify({ok:true,state:earned.read(a)}));return;}
    if(req.method==='POST'){
      let body='';for await(const chunk of req)body+=chunk;
      try{const r=earned.apply(a,JSON.parse(body));res.writeHead(r.conflict?409:200);res.end(JSON.stringify(r));}catch(e){res.writeHead(409);res.end(JSON.stringify({error:e.message}));}return;
    }res.writeHead(405).end();return;
  }
  if(path==='fixture-save'){
    const a=u.searchParams.get('account');if(![A,B].includes(a)){res.writeHead(400).end();return;}
    const current=cloud.get(a)??{version:0,save:null};res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');
    if(req.method==='GET'){res.end(JSON.stringify(current));return;}
    if(req.method==='PUT'){
      let body='';for await(const chunk of req)body+=chunk;
      const {save,version}=JSON.parse(body);
      if(version!==current.version){res.writeHead(409);res.end(JSON.stringify({conflict:true,version:current.version}));return;}
      const next={version:version+1,save};cloud.set(a,next);uploads.push({account:a,...next,at:Date.now()});res.end(JSON.stringify({conflict:false,version:next.version}));return;
    }
    res.writeHead(405).end();return;
  }
  if(path==='test-driver.mjs'){res.setHeader('Content-Type',mime['.mjs']);res.end(driver);return;}
  if(!files.has(path)){res.writeHead(404).end();return;}
  res.setHeader('Content-Type',mime[extname(path)]);res.setHeader('Cache-Control','no-store');
  let content=readFileSync(join(app,path));
  if(path==='index.html'&&!u.searchParams.has('plain'))content=content.toString('utf8').replace('</body>','<script type="module" src="test-driver.mjs"></script></body>');
  res.end(content);
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const origin='http://127.0.0.1:'+server.address().port+'/star-catcher/';
const profiles=[];
let child,ws,seq=0;const pending=new Map(),errors=[];
function call(method,params={},sessionId){return new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method));},10000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));});}
async function run(expression){const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;}
const click=selector=>run(`document.querySelector(${JSON.stringify(selector)}).click()`);
const status=()=>run("document.querySelector('#releaseAccountStatus').textContent");
async function screenshot(name){const {data}=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(join(screenshots,name+'.png'),Buffer.from(data,'base64'));}
const visible=(selector)=>run(`!document.querySelector(${JSON.stringify(selector)}).hidden`);
async function waitReady(){await until(()=>run("!!window.__uiFixture && !document.querySelector('#releaseAccountTrigger').hidden"));}
const guest='[data-account-view=guest]',signed='[data-account-view=profile]',action=p=>'[data-account-action='+p+']';
async function connectBrowser(){
  const profile=mkdtempSync(join(tmpdir(),'star-catcher-account-ui-browser-'));profiles.push(profile);
  child=spawn(exe,['--headless=new','--remote-debugging-port=0','--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--disable-background-networking','--mute-audio','--window-size=1280,900','about:blank'],{stdio:'ignore'});
  const port=await until(()=>Number(readFileSync(join(profile,'DevToolsActivePort'),'utf8').split(/\r?\n/)[0]));
  const info=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();ws=new WebSocket(info.find(x=>x.type==='page').webSocketDebuggerUrl);
  await new Promise((ok,fail)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',fail,{once:true});});
  ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}else if(m.method==='Page.javascriptDialogOpening')void call('Page.handleJavaScriptDialog',{accept:true});else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);});
  await call('Page.enable');await call('Runtime.enable');
}
try{
  await connectBrowser();
  if(replayTest){
    await call('Page.navigate',{url:origin+'?plain=1'});await until(()=>run("document.readyState==='complete'"));
    const spec={ruleset:RULESET,stage:1,seed:123456789,ship:'mint',tier:0,active:{engine:0,collector:0,scanner:0,shield:false,magnet:false},carry:freshCarry()};
    const proof=await run(`(async()=>{
      const {createRunRecorder}=await import('./src/cloud-save/release-run-recorder.mjs');
      const rec=createRunRecorder({id:'synthetic-browser-run',spec:${JSON.stringify(spec)}});
      for(let v=rec.view();v.status==='playing';v=rec.view()){
        const good=v.items.filter(o=>o.type!=='bomb'&&o.y+o.r>=425&&o.y-o.r<=474).sort((a,b)=>a.type==='star'&&b.type!=='star'?-1:b.type==='star'&&a.type!=='star'?1:b.y-a.y);
        const bombs=v.items.filter(o=>o.type==='bomb'&&o.y+o.r>=425&&o.y-o.r<=474);
        const x=good.find(o=>!bombs.some(b=>Math.abs(o.x-b.x)<88))?.x;
        rec.pointer(x===undefined?(bombs.some(o=>o.x<400)?761:39):x,{left:0,width:800});
        if(v.cooldown===0)rec.activate();rec.step();
      }
      return rec.proof();
    })()`);
    assert.deepEqual(Object.keys(proof).sort(),['frames','id']);assert.equal(proof.id,'synthetic-browser-run');
    const result=replayStage(spec,proof.frames);assert.equal(result.status,'completed');assert.deepEqual(result.reward,{credits:15,crystals:1});
    assert.equal(result.ticks,972);assert.deepEqual(errors,[]);
    console.log('PASS_BROWSER_REPLAY',JSON.stringify({result,frames:proof.frames.length,runtimeErrors:errors.length}));
  }else if(earnedTest){
    const seeded=await call('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('star-catcher-credits-v1','112');localStorage.setItem('star-catcher-crystals-v1','3');localStorage.setItem('star-catcher-crystals-migrated-v1','1')"});
    await call('Page.navigate',{url:origin+'?plain=1'});await until(()=>run("!!window.__releaseGameReady"));await call('Page.removeScriptToEvaluateOnNewDocument',{identifier:seeded.identifier});
    await run(`(async()=>{
      const bridge=(await window.__releaseGameReady).earned;
      const {createEarnedWalletController}=await import('./src/cloud-save/release-earned-wallet-controller.mjs');
      const {createEarnedEconomyClient}=await import('./src/cloud-save/release-earned-economy-client.mjs');
      let account='${A}',serial=0;
      const client={account:()=>account,economy(){const a=account;return createEarnedEconomyClient({request:(_p,o)=>fetch('fixture-earned?account='+a,{method:o.method,headers:{'Content-Type':'application/json'},...(o.body?{body:o.body}:{})})});}};
      const ctl=createEarnedWalletController({client,bridge,newId:()=> 'browser-'+(++serial)});
      bridge.connect(a=>ctl.execute(a));window.__earnedTest={state:()=>ctl.state(),switch(a){account=a;ctl.observe();return a?ctl.refresh():null;}};
      await ctl.refresh();
    })()`);
    const keys="['star-catcher-credits-v1','star-catcher-crystals-v1','star-catcher-shop-v1','star-catcher-ship-upgrades-v1','star-catcher-store-v1','star-catcher-store-runs-v1']";
    const guestEconomy=await run("JSON.stringify("+keys+".map(k=>localStorage.getItem(k)))");
    assert.equal(await run("document.querySelector('#walletCount').textContent"),'250');
    await click('#menuShipMarket');await click('#shipMarketGrid button[data-skin=gold]');await until(()=>earned.read(A).wallet.credits===220);await until(()=>run("window.__earnedTest.state().ready&&window.__earnedTest.state().snapshot.wallet.credits===220"));
    assert.deepEqual(earned.read(A).owned,['mint','gold']);assert.equal(await run("document.querySelector('#marketWallet').textContent"),'220');
    await click('#shipMarketBack');await click('#menuShipMarket');await click('#shipMarketGrid button[data-skin=shadowGhost]');await until(()=>earned.read(A).wallet.crystals===225);await until(()=>run("window.__earnedTest.state().ready&&window.__earnedTest.state().snapshot.wallet.crystals===225"));
    await click('#shipMarketBack');await click('#menuShop');await click('#shopGrid button[data-ship-upgrade=shadowGhost][data-upgrade-tier="1"]');await until(()=>earned.read(A).upgrades.shadowGhost===1);await until(()=>run("window.__earnedTest.state().ready&&window.__earnedTest.state().snapshot.wallet.crystals===75"));
    await click('#shopLaunch');assert.equal(await run("document.querySelector('#gamePanel').hidden"),true);
    await click('#shopBack');await click('#menuStore');await click('button[data-store-item=navGuide]');await until(()=>earned.read(A).modules.navGuide===1);await until(()=>run("window.__earnedTest.state().ready&&window.__earnedTest.state().snapshot.wallet.credits===100"));
    assert.equal(await run("document.querySelector('#storeWallet').textContent"),'100');await click('#storeBack');
    await run("window.__earnedTest.switch('"+B+"')");assert.equal(await run("document.querySelector('#walletCount').textContent"),'0');
    await run("window.__earnedTest.switch(null)");assert.equal(await run("document.querySelector('#walletCount').textContent"),'112');assert.equal(await run("document.querySelector('#crystalWalletCount').textContent"),'3');
    assert.equal(await run("JSON.stringify("+keys+".map(k=>localStorage.getItem(k)))"),guestEconomy);
    assert.deepEqual(errors,[]);await screenshot('earned-guest-restored');
    console.log('PASS_EARNED_WALLET_UI',JSON.stringify({shipPurchase:true,specialPurchase:true,upgrade:true,modulePurchase:true,guestRestored:true,accountSwitch:true,gameplayBlocked:true,unmodifiedStorage:true,runtimeErrors:errors.length}));
  }else{
  await call('Page.navigate',{url:origin+'?plain=1'});
  await until(()=>run("document.readyState==='complete'&&!!document.querySelector('#releaseAccountTrigger')&&window.__releaseGameReady?.then(()=>!!document.querySelector('#premiumTitanTestSelect').disabled)"));
  assert.equal(await visible('#releaseAccountTrigger'),false);assert.equal(await run("document.querySelector('#premiumTitanTestSelect').disabled"),true);
  // Seed the next document before game initialization, not the current page:
  // the existing game flushes its in-memory record at pagehide.
  const seeded=await call('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('star-catcher-galaxy-v1','{\"completed\":5,\"selectedWorldId\":\"comet-belt\"}');localStorage.setItem('star-catcher-best','789');localStorage.setItem('star-catcher-graphics-v1','balanced');localStorage.setItem('star-catcher-credits-v1','112');localStorage.setItem('star-catcher-crystals-v1','3');localStorage.setItem('star-catcher-crystals-migrated-v1','1')"});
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
  await call('Input.dispatchMouseEvent',{type:'mouseWheel',x:180,y:680,deltaX:0,deltaY:550});
  await until(()=>run("document.querySelector('#releaseAccountDialog').scrollTop>0"));
  await run("document.querySelector('#releaseAccountDialog').scrollTop=0");
  // Same-profile second tab must not initialize a stale game runtime.
  const second=await call('Target.createTarget',{url:origin+'?plain=1',background:true});
  try{const {sessionId}=await call('Target.attachToTarget',{targetId:second.targetId,flatten:true});
    await until(async()=>{const r=await call('Runtime.evaluate',{expression:"document.body?.textContent.includes('Игра уже открыта в другой вкладке')",returnByValue:true},sessionId);return r.result.value===true;});
  }finally{await call('Target.closeTarget',{targetId:second.targetId});}

  assert.equal(uploads.length,0);
  await click(action('restore'));await until(()=>visible('#releaseAccountAligned'));
  assert.equal(await run("(async()=> (await window.__releaseGameReady).read().statistics.bestScore)()"),456);
  assert.equal(await run("localStorage.getItem('star-catcher-best')"),'456');
  assert.equal(await run("JSON.parse(localStorage.getItem('star-catcher-release-progress-backup-v1')).save.statistics.bestScore"),789);
  assert.equal(await run("localStorage.getItem('star-catcher-credits-v1')"),'112');
  assert.equal(await run("localStorage.getItem('star-catcher-crystals-v1')"),'3');
  assert.equal(await run("(async()=> (await window.__releaseGameReady).read().statistics.achievements.unlocked.length)()"),2);
  assert.equal(await run("JSON.parse(localStorage.getItem('star-catcher-achievements-v1')).crystals"),7);
  assert.equal(uploads.length,0);await screenshot('mobile-restored');
  // Real timer, synthetic changed runtime (no real game saves or service).
  await click(action('auto'));const enabledAt=Date.now();
  await run("(async()=>{const b=await window.__releaseGameReady,s=b.read();s.progress.galaxy.completed=6;s.statistics.bestScore=987;s.statistics.achievements.unlocked.push('clean');localStorage.setItem('star-catcher-galaxy-v1',JSON.stringify(s.progress.galaxy));b.apply(s)})()");
  await sleep(2200);assert.equal(uploads.length,0);
  await until(()=>uploads.length===1,18500);
  assert.ok(uploads[0].at-enabledAt>=14000);assert.equal(uploads[0].account,A);
  assert.equal(cloud.get(A).save.statistics.bestScore,987);assert.equal(cloud.get(A).save.progress.galaxy.completed,6);assert.deepEqual(cloud.get(A).save.statistics.achievements.unlocked,['first','gold','clean']);
  await until(async()=>String(await status()).includes('сохранён в облаке'));
  await click(action('auto'));assert.equal(await run("document.querySelector('[data-account-action=auto]').getAttribute('aria-pressed')"),'false');
  await click(action('load'));await until(()=>visible('#releaseAccountSnapshots'));assert.match(await run("document.querySelector('#releaseAccountCloud').textContent"),/6 из 8.*987/);
  await screenshot('mobile-autosaved');
  // A v1 account record cannot implicitly claim local achievements even if
  // a pre-v2 owner marker matches the current account.
  const savedV2=cloud.get(A);const legacy=structuredClone(savedV2);legacy.save.schemaVersion=1;delete legacy.save.statistics.achievements;cloud.set(A,legacy);
  await click(action('load'));await until(()=>visible('#releaseAccountSnapshots'));assert.equal(await run("document.querySelector('[data-account-action=restore]').disabled"),true);
  assert.match(await run("document.querySelector('#releaseAccountChoiceNote').textContent"),/нет достижений/);
  cloud.set(A,savedV2);


  await run("window.__uiFixture.setMode('empty')");await click(action('load'));await until(async()=>String(await status()).includes('нет прогресса'));assert.match(await run("document.querySelector('#releaseAccountCloud').textContent"),/Сохранения ещё нет/);
  await run("window.__uiFixture.setMode('fail')");await click(action('load'));await until(async()=>String(await status()).includes('Не удалось прочитать'));assert.equal(await visible('#releaseAccountSnapshots'),false);
  await click(action('logout'));await until(()=>run("!document.querySelector('[data-account-view=guest]').hidden&&!document.querySelector('[data-account-action=google]').disabled"));
  await screenshot('mobile-guest');
  await click(action('google'));await until(()=>run("window.__uiFixture&&!document.querySelector('[data-account-view=profile]').hidden"));
  await click(action('load'));await until(()=>visible('#releaseAccountSnapshots'));
  assert.equal(await run("document.querySelector('[data-account-action=adopt]').disabled"),true);
  assert.equal(await run("document.querySelector('[data-account-action=restore]').disabled"),true);
  assert.equal(uploads.length,1);assert.equal(cloud.has(B),false);
  assert.match(await run("document.querySelector('#releaseAccountLocal').textContent"),/6 из 8.*987/);
  assert.equal(await visible('[data-account-action=backup]'),false);
  await run('window.__uiFixture.expire()');await until(()=>visible(guest));assert.equal(await visible('#releaseAccountSnapshots'),false);assert.match(await status(),/Сеанс завершён/);
  await click(action('close'));await run("window.__uiFixture.setMode('offline')");await click('#releaseAccountTrigger');await until(async()=>String(await status()).includes('Не удалось проверить'));
  assert.equal(await run("document.querySelector('[data-account-action=yandex]').disabled&&document.querySelector('[data-account-action=google]').disabled"),true);
  await run("window.__uiFixture.setMode('google-disabled')");await click(action('retry'));await until(()=>run("!document.querySelector('[data-account-action=yandex]').disabled"));
  assert.equal(await run("document.querySelector('[data-account-action=google]').disabled"),true);assert.deepEqual(errors,[]);
  // Independent browser profile, no local owner or progress from first session.
  await Promise.race([call('Browser.close'),sleep(1000)]);ws.close();await sleep(250);
  await connectBrowser();
  await call('Page.navigate',{url:origin});await waitReady();await click('#releaseAccountTrigger');
  await until(()=>run("!document.querySelector('[data-account-action=yandex]').disabled"));
  assert.equal(await run("localStorage.getItem('star-catcher-release-progress-owner-v1')"),null);
  await click(action('yandex'));await until(()=>run("window.__uiFixture&&!document.querySelector('[data-account-view=profile]').hidden"));
  await click(action('load'));await until(()=>visible('#releaseAccountSnapshots'));
  assert.match(await run("document.querySelector('#releaseAccountCloud').textContent"),/6 из 8.*987/);
  assert.match(await run("document.querySelector('#releaseAccountLocal').textContent"),/0 из 8.*0/);
  await click(action('restore'));await until(()=>visible('#releaseAccountAligned'));
  assert.equal(await run("(async()=> (await window.__releaseGameReady).read().statistics.achievements.unlocked.length)()"),3);
  assert.equal(await run("JSON.parse(localStorage.getItem('star-catcher-achievements-v1')).crystals"),7);
  assert.equal(await run("localStorage.getItem('star-catcher-crystals-v1')"),'0');
  await screenshot('independent-session');
  assert.equal(uploads.length,1);assert.deepEqual(errors,[]);
  console.log('PASS_RELEASE_UI',JSON.stringify({defaultHidden:true,testTitanDisabled:true,yandexMock:true,googleMock:true,readOnly:true,empty:true,networkFailure:true,expiry:true,logout:true,keyboardEscape:true,mobile390:true,restore:true,autosave15s:true,foreignBlocked:true,independentSession:true,secondTabBlocked:true,scrollable:true,runtimeErrors:errors.length,screenshots}));
  }
}catch(e){if(ws?.readyState===1){try{console.error('UI_DIAG',await run("({url:location.href,ready:document.readyState,status:document.querySelector('#releaseAccountStatus')?.textContent,dialog:document.querySelector('#releaseAccountDialog')?.open})"),errors);}catch{}}throw e;}
finally{if(ws?.readyState===1){try{await Promise.race([call('Browser.close'),sleep(1000)]);}catch{}ws.close();}else child?.kill();
  await new Promise(r=>server.close(r));await sleep(250);for(const profile of profiles)try{rmSync(profile,{recursive:true,force:true});}catch{}if(process.argv[2])try{rmSync(workspace,{recursive:true,force:true});}catch{}}
