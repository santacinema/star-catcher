import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import vm from 'node:vm';
const dir=mkdtempSync(join(tmpdir(),'star-catcher-preview-'));
let html;try{const file=join(dir,'preview.html');execFileSync(process.execPath,[fileURLToPath(new URL('../../../scripts/build-portable-preview.mjs',import.meta.url)),file]);html=readFileSync(file,'utf8');}finally{rmSync(dir,{recursive:true,force:true});}
const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const prefix='portable-preview-v1:';
const save={schemaVersion:1,progress:{galaxy:{completed:2,selectedWorldId:'first-flight'}},settings:{graphicsQuality:'balanced'},statistics:{bestScore:123}};
function boot(pending){const values=new Map([['star-catcher-best','99999'],[prefix+'star-catcher-best','10'],[prefix+'star-catcher-credits-v1','17']]);if(pending!==undefined)values.set(prefix+'pending-restore',pending);const localStorage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)};const window={};vm.runInNewContext(scripts[0],{window,localStorage});return {values,window};}
test('all five embedded scripts parse and no external script or stylesheet',()=>{assert.equal(scripts.length,5);for(const script of scripts)new vm.Script(script);assert.doesNotMatch(html,/<script\s+src=|rel="stylesheet"\s+href=/);assert.doesNotMatch(scripts[3],/\blocalStorage\b/);});
test('restore only permitted test keys; preserve original and currency',()=>{const {values}=boot(JSON.stringify(save));assert.equal(values.get('star-catcher-best'),'99999');assert.equal(values.get(prefix+'star-catcher-best'),'123');assert.equal(values.get(prefix+'star-catcher-credits-v1'),'17');assert.equal(values.get(prefix+'star-catcher-graphics-v1'),'balanced');assert.equal(JSON.parse(values.get(prefix+'restore-backup'))['star-catcher-best'],'10');assert.equal(values.has(prefix+'pending-restore'),false);});
test('invalid and tampered imports retain prior data',()=>{for(const pending of ['not json',JSON.stringify({...save,wallet:99})]){const {values}=boot(pending);assert.equal(values.get(prefix+'star-catcher-best'),'10');assert.equal(values.get('star-catcher-best'),'99999');assert.equal(values.get(prefix+'star-catcher-credits-v1'),'17');assert.equal(values.has(prefix+'pending-restore'),false);}});
test('fresh launch does not touch stored data',()=>{const {values}=boot();assert.equal(values.size,3);});

test('test fleet renders nine actual game cards, funded upgrades and selectable ships',()=>{
 const code=scripts[3];
 const part=(begin,end)=>{const a=code.indexOf(begin),b=code.indexOf(end,a+begin.length);assert.ok(a>=0&&b>a,begin);return code.slice(a,b);};
 const shopGrid={innerHTML:''},shipMarketGrid={innerHTML:''},shopScreen={hidden:false},shipMarketScreen={hidden:true};
 let saved=0,updated=0;
 const context={shopGrid,shipMarketGrid,shopScreen,shipMarketScreen,document:{querySelector:()=>({})},setHudText:()=>{},drawShopPreviews:()=>{},saveShop:()=>{saved++},updateWalletUI:()=>{updated++},saveCrystalBalance:()=>{},renderShipAbility:()=>{},draw:()=>{},confirm:()=>true};
 vm.createContext(context);
 vm.runInContext(part('const skinDefs=[',' const titanTestButton')+`\nlet ownedSkins=['mint'],selectedSkin='mint',credits=17,crystalBalance=0,shipUpgrades={shadowGhost:0,starGuardian:0};\n`+part('// PREVIEW_FLEET_START','// PREVIEW_FLEET_END')+part('function escapeHTML','\n',)+part('function safeCssColor','\n')+part('function shipAbilityStats','\n')+part('function renderShop(','function showMenuScreen(')+part('function handleShipGridClick(','\nshopGrid.addEventListener'),context);
 vm.runInContext("renderShop('hangar')",context);
 assert.equal([...shopGrid.innerHTML.matchAll(/data-skin="([^"]+)"/g)].length,9);
 assert.match(shopGrid.innerHTML,/data-skin="phantom"\s*>Выбрать/);
 assert.match(shopGrid.innerHTML,/data-skin="supernova"\s*>Выбрать/);
 assert.match(shopGrid.innerHTML,/data-ship-upgrade="shadowGhost" data-upgrade-tier="1" disabled/);
 vm.runInContext("refillPreviewWallet();renderShop('hangar')",context);
 assert.equal(vm.runInContext('credits',context),1000);
 assert.equal(vm.runInContext('crystalBalance',context),2000);
 assert.match(shopGrid.innerHTML,/data-ship-upgrade="shadowGhost" data-upgrade-tier="1"\s*>/);
 assert.match(shopGrid.innerHTML,/data-ship-upgrade="starGuardian" data-upgrade-tier="1"\s*>/);
 vm.runInContext(`handleShipGridClick({target:{closest:s=>s==='button[data-skin]'?{dataset:{skin:'phantom'}}:null}})`,context);
 assert.equal(vm.runInContext('selectedSkin',context),'phantom');
 vm.runInContext(`handleShipGridClick({target:{closest:s=>s==='button[data-skin]'?{dataset:{skin:'supernova'}}:null}})`,context);
 assert.equal(vm.runInContext('selectedSkin',context),'supernova');
 vm.runInContext(`handleShipGridClick({target:{closest:s=>s==='button[data-ship-upgrade]'?{dataset:{shipUpgrade:'shadowGhost',upgradeTier:'1'}}:null}})`,context);
 assert.equal(vm.runInContext('shipUpgrades.shadowGhost',context),1);
 assert.equal(vm.runInContext('crystalBalance',context),1850);
 assert.ok(saved>=4&&updated>=4);
 assert.match(html,/id="portableWallet"/);
});
