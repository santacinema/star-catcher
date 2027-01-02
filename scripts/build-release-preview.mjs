import {readFile,mkdir,copyFile,writeFile,stat} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const required=['world-catalog.js','progression.js','favicon.svg',
  'src/cloud-save/release-account-client.mjs','src/cloud-save/release-earned-economy-client.mjs','src/cloud-save/release-earned-wallet-controller.mjs','src/cloud-save/release-profiles.mjs','src/cloud-save/safe-sync.mjs','src/cloud-save/release-progress.mjs',
  'src/cloud-save/ui/account-ui.mjs','src/cloud-save/ui/bootstrap.mjs','src/cloud-save/ui/panel.css'];
const trigger='<button id="releaseAccountTrigger" type="button" aria-haspopup="dialog" hidden><span><strong>Профиль пилота</strong><small>Войти или продолжить без входа</small></span><b aria-hidden="true">→</b></button>';

// The original game closure owns its in-memory record. The preview-only bridge
// updates that state after the coordinator has backed up and validated storage.
// A single active preview runtime per origin prevents a second stale game tab
// from flushing its older record. If Web Locks is absent, guest/read-only works.
const runtimeStart = `window.__releaseGameReady=(async()=>{
  let writable=false;
  if(navigator.locks?.request){
    writable=await new Promise((resolve,reject)=>{
      navigator.locks.request('star-catcher-release-runtime-v1',{ifAvailable:true},lock=>{
        resolve(!!lock);
        if(lock)return new Promise(()=>{}); // held for this document's lifetime
      }).catch(reject);
    }).catch(()=>false);
    if(!writable){
      const warning=document.createElement('main');
      const h=document.createElement('h2');h.textContent='Игра уже открыта в другой вкладке';
      const p=document.createElement('p');p.textContent='Закройте другую вкладку тестовой игры и обновите эту страницу.';
      const b=document.createElement('button');b.textContent='Обновить';b.onclick=()=>location.reload();
      warning.append(h,p,b);document.body.replaceChildren(warning);return null;
    }
  }
  try{
    const {recoverInterruptedRestore,PENDING_KEY}=await import('./src/cloud-save/release-progress.mjs');
    if(writable)recoverInterruptedRestore(localStorage);
    else if(localStorage.getItem(PENDING_KEY)!==null)throw Error('Pending recovery requires exclusive access');
  }catch{
    const warning=document.createElement('main');warning.textContent='Не удалось безопасно восстановить локальное сохранение. Обновите страницу. Резервная копия не удалена.';
    document.body.replaceChildren(warning);return null;
  }
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
  return (()=>{
'use strict';`;
const runtimeEnd = `
return Object.freeze({
  writable,
  read:()=>({schemaVersion:2,progress:{galaxy:{completed:galaxyCompleted,selectedWorldId:galaxySelectedWorldId}},settings:{graphicsQuality},statistics:{bestScore:best,achievements:{unlocked:[...achievementData.unlocked],crystals:achievementData.crystals,gold:achievementData.gold}}}),
  canRestore:save=>writable&&mode==='ready'&&!menuScreen.hidden&&gamePanel.hidden&&
    save.schemaVersion===2&&localStorage.getItem('star-catcher-crystals-migrated-v1')==='1'&&localStorage.getItem('star-catcher-crystals-v1')!==null,
  apply(save){
    if(mode!=='ready'||menuScreen.hidden||!gamePanel.hidden)throw Error('Return to main menu first');
    clearTimeout(bestSaveTimer);clearTimeout(achievementSaveTimer);
    if(save.schemaVersion!==2)throw Error('Version 2 required');
    achievementData={unlocked:[...save.statistics.achievements.unlocked],crystals:save.statistics.achievements.crystals,gold:save.statistics.achievements.gold};
    galaxyCompleted=save.progress.galaxy.completed;galaxySelectedWorldId=save.progress.galaxy.selectedWorldId;
    best=save.statistics.bestScore;bestEl.textContent=String(best);
    graphicsQuality=save.settings.graphicsQuality;
    syncGraphicsSettings();particles=[];updateWalletUI();draw();
  }
});
  })();
})();
</script>`;

// Mock-only wallet bridge: opt-in at build time, never used by normal preview or public game.
const earnedStart = `
let earnedAccount=null,earnedReady=false,earnedGuest=null,earnedCommand=null,earnedBusy=false,earnedEpoch=0;
const earnedLocked=()=>earnedAccount!==null;
function earnedMutation(action){
  if(!earnedReady||earnedBusy||!earnedCommand){announce('Облачный кошелёк недоступен. Проверьте профиль.');return;}
  earnedBusy=true;
  const callback=earnedCommand,epoch=earnedEpoch;
  Promise.resolve().then(()=>{if(epoch===earnedEpoch&&earnedLocked())return callback(action);}).catch(()=>{if(epoch===earnedEpoch)announce('Не удалось подтвердить покупку.');}).finally(()=>{if(epoch===earnedEpoch)earnedBusy=false;});
}
function earnedShipClick(e){
  e.stopPropagation();
  if(!earnedReady||earnedBusy)return;
  const u=e.target.closest('button[data-ship-upgrade]'),button=e.target.closest('button[data-skin]');
  if(u){const id=u.dataset.shipUpgrade,tier=Number(u.dataset.upgradeTier);if(!['shadowGhost','starGuardian'].includes(id)||!ownedSkins.includes(id)||tier!==(shipUpgrades[id]||0)+1)return;
    if(confirm('Купить улучшение '+tier+' уровня за '+[150,250,400][tier-1]+' кристаллов?'))earnedMutation({action:'upgrade_ship',ship:id});return;}
  if(!button||button.disabled)return;
  const skin=skinDefs.find(s=>s.id===button.dataset.skin);if(!skin||skin.premium||skin.id==='astralTitan')return;
  if(ownedSkins.includes(skin.id)){earnedMutation({action:'select_ship',ship:skin.id});return;}
  if(confirm('Купить корабль «'+skin.name+'» за '+skin.price+(skin.currency==='crystal'?' кристаллов':' кредитов')+'?'))earnedMutation({action:'buy_ship',ship:skin.id});
}
function earnedStoreClick(id,runs,pack){
  if(!earnedReady||earnedBusy)return;
  if(['navGuide','stabilizer','chronometer'].includes(id))earnedMutation({action:'buy_module',module:id});
  else if(['engine','collector','scanner','shield','magnet'].includes(id))earnedMutation({action:'buy_module',module:id,quantity:runs??pack});
}
function earnedFields(){return {wallet:{credits,crystals:crystalBalance},owned:[...ownedSkins],selected:selectedSkin,upgrades:{...shipUpgrades},modules:{...storeData},runs:{...storeRuns}};}
function applyEarnedFields(s){credits=s.wallet.credits;crystalBalance=s.wallet.crystals;ownedSkins=[...s.owned];selectedSkin=s.selected;shipUpgrades={...s.upgrades};storeData={...s.modules};storeRuns={...s.runs};updateWalletUI();renderShop();renderShipAbility();draw();}
function clearEarnedFields(){
  if(!earnedAccount)return;earnedReady=false;
  applyEarnedFields({wallet:{credits:0,crystals:0},owned:['mint'],selected:'mint',upgrades:{shadowGhost:0,starGuardian:0},modules:{shield:0,magnet:0,engine:0,collector:0,scanner:0,stabilizer:0,chronometer:0,navGuide:0},runs:{engine:0,collector:0,scanner:0}});
  maskEarnedWallet();
}
function maskEarnedWallet(){if(earnedLocked()&&!earnedReady)for(const id of ['walletCount','shopWallet','marketWallet','storeWallet','crystalWalletCount','shopCrystalWallet','marketCrystalWallet'])setHudText(document.querySelector('#'+id),'—');}
const earnedBridge=Object.freeze({
  setAccount(a){
    if(a===earnedAccount)return;
    if(a!==null&&earnedGuest===null){if(mode!=='ready'||!gamePanel.hidden)throw Error('Return to menu before entering wallet');flushShopSave();saveStoreData();earnedGuest=earnedFields();}
    earnedEpoch++;earnedAccount=a;earnedReady=false;earnedBusy=false;
    if(a===null){if(earnedGuest){applyEarnedFields(earnedGuest);earnedGuest=null;}return;}
    clearEarnedFields();
  },
  clearEarned:clearEarnedFields,
  applyEarned(s){if(!earnedAccount)throw Error('No earned account');earnedReady=true;try{applyEarnedFields(s);}catch(e){earnedReady=false;clearEarnedFields();throw e;}},
  connect(fn){if(typeof fn!=='function')throw Error('Invalid command handler');earnedCommand=fn;}
});
`;
function renderEarnedWalletCandidate(html){
  const once=(from,to)=>{if(html.split(from).length!==2)throw Error('Earned candidate template changed: '+from);html=html.replace(from,to);};
  once("'use strict';", "'use strict';"+earnedStart);
  once('  writable,\n  read:()=>','  writable,\n  earned:earnedBridge,\n  read:()=>');
  once('function handleShipGridClick(e){','function handleShipGridClick(e){if(earnedLocked()){earnedShipClick(e);return;}');
  once('function buyStoreItem(id,runs,pack){','function buyStoreItem(id,runs,pack){if(earnedLocked()){earnedStoreClick(id,runs,pack);return;}');
  // Never flush authenticated values into the guest's persistent storage.
  for(const f of ['saveShipUpgrades','saveCrystalBalance','saveStoreData','flushShopSave','awardCrystal'])once('function '+f+'(){','function '+f+'(){if(earnedLocked())return;');
  once('function awardCredits(amount){','function awardCredits(amount){if(earnedLocked())return;');
  once("function renderStore(){setHudText(document.querySelector('#storeWallet'),credits);","function renderStore(){setHudText(document.querySelector('#storeWallet'),earnedLocked()&&!earnedReady?'—':credits);");
  once("setHudText(document.querySelector('#menuAchievements'),achievementData.unlocked.length+'/6');renderStore()}","setHudText(document.querySelector('#menuAchievements'),achievementData.unlocked.length+'/6');renderStore();maskEarnedWallet()}");
  // Without a trusted run verifier, signed-in gameplay stays blocked only in this mock build.
  for(const f of ['start(startLevelNumber=1)','launchSelectedShip(levelNumber=1)','launchCampaignLevel(levelNumber)','continueLevel()'])once('function '+f+'{','function '+f+"{if(earnedLocked()){announce('Облачные игровые награды ещё не подключены.');return;}");
  return html;
}

// Pure transformation: existing production HTML is never rewritten by this build.
export function renderReleasePreview(source,panel,{earnedWalletCandidate=false}={}){
  let html=source.replace(/\r\n/g,'\n'); // normalize only the generated copy
  const once=(from,to)=>{if(html.split(from).length!==2)throw Error('Release preview template changed: '+from);html=html.replace(from,to);};
  once('<html lang="ru">','<html lang="ru" data-release-accounts="preview">');
  once('</head>','<link rel="stylesheet" href="src/cloud-save/ui/panel.css">\n</head>');
  once('<div class="menu-wallet">',trigger+'\n<div class="menu-wallet">');
  once('</body>',panel+'\n<script type="module" src="src/cloud-save/ui/bootstrap.mjs"></script>\n</body>');
  once("(()=>{\n'use strict';",runtimeStart);
  once('\n})();\n</script>',runtimeEnd);
  // Disable existing session-only Titan test access in this preview build ONLY.
  once('const TEMPORARY_TITAN_TEST_UNLOCK=true;','const TEMPORARY_TITAN_TEST_UNLOCK=false;');
  if(/\/sandbox\/test-progress|\/sandbox\/orders|localCloudPanel|remotePreviewSession/.test(html))throw Error('Test-only cloud controls forbidden in release preview');
  return earnedWalletCandidate===true?renderEarnedWalletCandidate(html):html;
}

export async function buildReleasePreview({sourceDir=root,outDir,earnedWalletCandidate=false}={}){
  if(typeof outDir!=='string'||!outDir)throw Error('Explicit new output directory required');
  sourceDir=resolve(sourceDir);outDir=resolve(outDir);
  // Refuse existing output rather than ever clearing/replacing user files.
  try{await stat(outDir);throw Error('Output already exists');}catch(e){if(e.code!=='ENOENT')throw e;}
  const source=await readFile(join(sourceDir,'index.html'),'utf8'),panel=await readFile(join(sourceDir,'src/cloud-save/ui/panel.html'),'utf8');
  const html=renderReleasePreview(source,panel,{earnedWalletCandidate});
  for(const p of required)if(!(await stat(join(sourceDir,p))).isFile())throw Error('Missing input: '+p);
  await mkdir(outDir);
  const app=join(outDir,'star-catcher');await mkdir(app);
  await writeFile(join(app,'index.html'),html,'utf8');
  for(const p of required){const dest=join(app,p);await mkdir(dirname(dest),{recursive:true});await copyFile(join(sourceDir,p),dest);}
  return app;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  if(process.argv.length!==4||process.argv[2]!=='--out')throw Error('Usage: node scripts/build-release-preview.mjs --out NEW_DIRECTORY');
  console.log('Isolated preview build:',await buildReleasePreview({outDir:process.argv[3]}));
}
