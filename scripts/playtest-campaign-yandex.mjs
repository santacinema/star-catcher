// Disposable Yandex Browser profile; local-only content and synthetic progress.
// Tests the actual UI/transition functions, not human collection skill.
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
const root=new URL('../',import.meta.url),exe=process.env.YANDEX_BROWSER_PATH||'C:\\Program Files\\Yandex\\YandexBrowser\\Application\\browser.exe';
assert.ok(existsSync(exe),'Yandex Browser must be installed');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=20000){const t=Date.now();while(Date.now()-t<ms){try{const v=await fn();if(v)return v;}catch{}await sleep(120);}throw Error('Timed out waiting for condition');}
const allowed={'/':'index.html','/index.html':'index.html','/world-catalog.js':'world-catalog.js','/progression.js':'progression.js','/favicon.svg':'favicon.svg'};
const server=createServer((req,res)=>{
  const path=allowed[new URL(req.url,'http://127.0.0.1').pathname];if(!path){res.writeHead(404).end();return;}
  res.setHeader('Content-Type',path.endsWith('.html')?'text/html; charset=utf-8':path.endsWith('.js')?'text/javascript; charset=utf-8':'image/svg+xml');
  res.setHeader('Cache-Control','no-store');
  let content=readFileSync(new URL(path,root));
  if(path==='index.html'){
    // Local test bridge inside the existing IIFE, never written into index.html.
    const text=content.toString('utf8'),pattern=/showMenuScreen\('menu'\);\s*draw\(\);\s*\}\)\(\);/g;
    assert.equal([...text.matchAll(pattern)].length,1,'Expected one game initialization');
    content=text.replace(pattern,match=>match.replace(/\}\)\(\);$/,`
Object.defineProperty(window,'__campaignTest',{value:Object.freeze({
 state:()=>({mode,level,completed:galaxyCompleted,target:currentLevelConfig().targetStars,duration:currentLevelConfig().durationSeconds,world:getWorldForLevel(level).id,headline:headline.textContent,lives,expectedLives:maxLives()*2,winner:achievementData.unlocked.includes('winner')}),
 complete:()=>{const target=currentLevelConfig().targetStars;for(let i=0;i<target;i++)countStageStar();},
 next:()=>startBtn.click(),lose:()=>end('time')
})});})();`));
  }
  res.end(content);
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const origin='http://127.0.0.1:'+server.address().port;
const profile=mkdtempSync(join(tmpdir(),'star-catcher-campaign20-browser-'));
let child,ws,seq=0;const pending=new Map(),errors=[];
function call(method,params={}){return new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method));},10000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));});}
async function run(expression){const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;}
try{
  child=spawn(exe,['--headless=new','--remote-debugging-port=0','--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--disable-background-networking','--mute-audio','--window-size=1280,900','about:blank'],{stdio:'ignore'});
  const port=await until(()=>Number(readFileSync(join(profile,'DevToolsActivePort'),'utf8').split(/\r?\n/)[0]));
  const info=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  ws=new WebSocket(info.find(x=>x.type==='page').webSocketDebuggerUrl);
  await new Promise((ok,fail)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',fail,{once:true});});
  ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);});
  await call('Page.enable');await call('Runtime.enable');
  let {identifier}=await call('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('star-catcher-galaxy-v1',JSON.stringify({completed:7,selectedWorldId:'comet-belt'}));"});
  await call('Page.navigate',{url:origin});await until(()=>run("Boolean(window.__campaignTest&&document.querySelector('#menuPlay'))"));
  await call('Page.removeScriptToEvaluateOnNewDocument',{identifier});
  assert.equal(await run('__campaignTest.state().completed'),7);
  await run("document.querySelector('#menuPlay').click()");
  assert.match(await run("document.querySelector('#galaxyProgressText').textContent"),/7 \/ 20/);
  assert.equal(await run("document.querySelectorAll('#galaxyWorldGrid [data-world-id]').length"),10);
  assert.equal(await run("document.querySelector('[data-world-id=aurora-rift]').disabled"),true);
  // Mobile viewport only: not a real phone test.
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  assert.equal(await run("document.documentElement.scrollWidth<=document.documentElement.clientWidth+1"),true);
  await call('Emulation.clearDeviceMetricsOverride');
  await run("document.querySelector('[data-world-id=comet-belt]').click();document.querySelector('[data-launch-level=\"8\"]').click()");
  await until(()=>run("__campaignTest.state().mode==='playing' && __campaignTest.state().level===8"));
  const completed=[];
  for(let n=8;n<=20;n++){
    const pre=await run("__campaignTest.state()");
    assert.equal(pre.mode,'playing');assert.equal(pre.level,n);assert.ok(pre.target>=17);
    // Allow actual browser render frames before advancing by synthetic collected stars.
    await run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    const post=await run("(()=>{__campaignTest.complete();return {...__campaignTest.state(),saved:JSON.parse(localStorage.getItem('star-catcher-galaxy-v1'))}})()");
    assert.equal(post.completed,n);assert.equal(post.saved.completed,n);
    if(n===20){assert.equal(post.mode,'ended');assert.match(post.headline,/ПОБЕДА/);}
    else{assert.equal(post.mode,'levelup');assert.equal(post.level,n+1);assert.equal(post.lives,post.expectedLives);
      assert.equal(await run('__campaignTest.state().mode'),'levelup');await run('__campaignTest.next()');assert.equal(await run('__campaignTest.state().mode'),'playing');}
    completed.push({level:n,world:pre.world,target:pre.target,seconds:pre.duration});
  }
  assert.equal(await run("__campaignTest.state().winner"),true);
  const beforeReload=await run('performance.timeOrigin');await call('Page.reload');await until(()=>run(`performance.timeOrigin!==${beforeReload}&&window.__campaignTest&&__campaignTest.state().completed===20`));
  await run("document.querySelector('#menuPlay').click()");
  assert.match(await run("document.querySelector('#galaxyProgressText').textContent"),/20 \/ 20/);
  await run("document.querySelector('[data-world-id=chronos-rings]').click()");
  assert.equal(await run("document.querySelector('[data-launch-level=\"20\"]').disabled"),false);
  await run("document.querySelector('[data-launch-level=\"20\"]').click()");await until(()=>run("__campaignTest.state().mode==='playing'&&__campaignTest.state().level===20"));
  await run("__campaignTest.lose()");assert.equal(await run('__campaignTest.state().mode'),'ended');assert.equal(await run('__campaignTest.state().completed'),20);
  assert.deepEqual(errors,[]);
  console.log('PASS_YANDEX_CAMPAIGN',JSON.stringify({oldSave:7,newStages:completed,finalSave:20,viewport390:true,replay:true,lossPreservesProgress:true,runtimeErrors:errors.length}));
}catch(e){if(ws?.readyState===1){try{console.error('BROWSER_DIAG',await run("({url:location.href,ready:document.readyState,bridge:!!window.__campaignTest,state:window.__campaignTest?.state(),menu:!!document.querySelector('#menuPlay')})"),errors);}catch{}}throw e;}finally{
  if(ws?.readyState===1){try{await Promise.race([call('Browser.close'),sleep(1000)]);}catch{}ws.close();}else child?.kill();
  await new Promise(r=>server.close(r));await sleep(250);try{rmSync(profile,{recursive:true,force:true});}catch{}
}
