import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'..');
const read=name=>readFileSync(resolve(root,name),'utf8').replace(/\r\n/g,'\n');
const localCloud=process.argv.includes('--local-cloud');
const remoteCloud=process.argv.includes('--remote-cloud');
if(localCloud&&remoteCloud)throw Error('Choose exactly one cloud mode');
const prefix=remoteCloud?'https-cloud-preview-v1:':localCloud?'loopback-cloud-preview-v1:':'portable-preview-v1:';
const game=read('game.js');
const keys=[...new Set([...game.matchAll(/localStorage\.(?:getItem|setItem|removeItem)\('([^']+)'/g)].map(m=>m[1]))];
if(keys.length!==11 || keys.some(k=>!k.startsWith('star-catcher-'))) throw Error('Review storage inventory before building');
// All game storage references use the same local-only namespace, including the migration marker.
let namespaced=game.replace(/\blocalStorage\b/g,'previewStorage');
// Add test-only access after ordinary save loading, without changing production game.js.
function insertBeforeOnce(source,anchor,addition){
 if(source.split(anchor).length!==2)throw Error('Preview hook changed: '+anchor);
 return source.replace(anchor,()=>addition+'\n'+anchor);
}
namespaced=insertBeforeOnce(namespaced,"const menuScreen=document.querySelector('#menuScreen')",String.raw`
// PREVIEW_FLEET_START
ownedSkins=skinDefs.filter(ship=>ship.currency!=='premium').map(ship=>ship.id);
function refillPreviewWallet(){
 credits=Math.max(1000,Number.isFinite(credits)?credits:0);
 crystalBalance=Math.max(2000,Number.isFinite(crystalBalance)?crystalBalance:0);
 saveShop();updateWalletUI();
}
// PREVIEW_FLEET_END
`);
namespaced=insertBeforeOnce(namespaced,"\nupdateWalletUI();\nsyncGraphicsSettings();",String.raw`
window.flushPreviewProgress=()=>{flushBestSave();flushAchievementSave();flushShopSave();saveStoreData();};
document.querySelector('#portableWallet').addEventListener('click',()=>{
 refillPreviewWallet();
 document.querySelector('#portableWalletStatus').textContent='Тестовый баланс пополнен. Все корабли доступны в ангаре.';
});
`);
const sync=read('src/cloud-save/safe-sync.mjs').replace(/\bexport /g,'');
const testProgress=remoteCloud?`const {readTestProgress,planTestProgressRestore,TEST_PROGRESS_KEYS,createTestProgressSync}=(()=>{\n${read('src/cloud-save/save-schema.mjs').replace(/\bexport /g,'')}\n${read('src/cloud-save/test-progress.mjs').replace("import {serializeLocalStorage,deserializeCloudSave,LOCAL_SAVE_KEYS} from './save-schema.mjs';",'').replace(/\bexport /g,'')}\nreturn {readTestProgress,planTestProgressRestore,TEST_PROGRESS_KEYS,createTestProgressSync};\n})();`:'';
const storage=`const previewStorage=Object.freeze({getItem:key=>localStorage.getItem(${JSON.stringify(prefix)}+key),setItem:(key,value)=>localStorage.setItem(${JSON.stringify(prefix)}+key,value),removeItem:key=>localStorage.removeItem(${JSON.stringify(prefix)}+key)});`;
const boot=`${storage}\n${sync}\n${testProgress}\n`+String.raw`
(function(){
 try {
  const full=typeof planTestProgressRestore==='function'&&previewStorage.getItem('pending-test-progress');
  const pending=full||previewStorage.getItem('pending-restore');
  if(!pending)return;
  const input=JSON.parse(pending);
  const wrapped=Boolean(full&&input&&Object.hasOwn(input,'owner'));
  if(wrapped&&(Object.keys(input).length!==2||typeof input.owner!=='string'||! /^(?:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}|remote-(?:smoke|preview)-[a-f0-9]{16}-[ab])$/.test(input.owner)))throw Error('Invalid restore owner');
  const plan=full?planTestProgressRestore(wrapped?input.save:input):planSafeRestore(input);
  const oldOwner=full?previewStorage.getItem('cloud-progress-owner'):null;
  const backup=Object.fromEntries((full?TEST_PROGRESS_KEYS:SYNC_KEYS).map(k=>[k,previewStorage.getItem(k)]));
  previewStorage.setItem('restore-backup',JSON.stringify(backup));
  try { for(const [k,v] of Object.entries(plan))previewStorage.setItem(k,v);if(wrapped)previewStorage.setItem('cloud-progress-owner',input.owner); }
  catch(e){for(const [k,v] of Object.entries(backup)){if(v===null)previewStorage.removeItem(k);else previewStorage.setItem(k,v);}if(wrapped){if(oldOwner===null)previewStorage.removeItem('cloud-progress-owner');else previewStorage.setItem('cloud-progress-owner',oldOwner);}throw e;}
  previewStorage.removeItem(full?'pending-test-progress':'pending-restore');
  window.previewRestoreResult=full?'Полный тестовый прогресс восстановлен. Платные права не изменены.':'Прогресс восстановлен. Валюта и корабли не изменены.';
 }catch(e){try{previewStorage.removeItem('pending-restore');if(typeof planTestProgressRestore==='function')previewStorage.removeItem('pending-test-progress')}catch{};window.previewRestoreResult='Восстановление не завершено. Проверьте сохранение.';}
})();`;
const control=String.raw`
(function(){
 const panel=document.querySelector('#portableSave');
 const field=panel.querySelector('textarea');const status=panel.querySelector('[role=status]');
 if(window.previewRestoreResult){panel.open=true;status.textContent=window.previewRestoreResult;}
 panel.querySelector('#portableExport').onclick=()=>{try{field.value=JSON.stringify(readSafeLocal(previewStorage));field.focus();field.select();status.textContent='Скопируйте код на другое устройство. Только карта, рекорд и графика.';}catch{status.textContent='Не удалось прочитать тестовое сохранение.';}};
 panel.querySelector('#portableImport').onclick=()=>{try{if(field.value.length>4000)throw Error('too large');const save=validateSafeSave(JSON.parse(field.value));if(!window.confirm('Заменить карту, рекорд и настройки графики в этой тестовой копии?'))return;previewStorage.setItem('pending-restore',JSON.stringify(save));location.reload();}catch{status.textContent='Неверный код или хранилище недоступно. Прогресс не изменён.';}};
})();`;
const panel=`<details id="portableSave" style="margin:8px 0;padding:8px;border:1px solid #53d9ff55;border-radius:10px;text-align:left;font-size:13px;background:#102338"><summary style="cursor:pointer;color:#9be9ff">ТЕСТ · все корабли открыты</summary><p>Автономно, без входа и платежей. Все 9 кораблей доступны в ангаре. Прогресс не связан с основной игрой.</p><button type="button" class="secondary" id="portableWallet">Пополнить тестовый баланс · 1000 ⭐ / 2000 💎</button><p id="portableWalletStatus" aria-live="polite"></p><p>Ручной перенос карты, рекорда и графики:</p><textarea aria-label="Код переноса прогресса" rows="3" style="width:100%;box-sizing:border-box;font:inherit;color:#fff;background:#071423;border:1px solid #527f98"></textarea><div style="display:flex;flex-wrap:wrap;gap:6px"><button type="button" class="secondary" id="portableExport">Получить код</button><button type="button" class="secondary" id="portableImport">Восстановить код</button></div><p role="status" aria-live="polite"></p></details>`;
const script=s=>'<script>'+s.replace(/<\/script/gi,'<\\/script')+'</script>';
const cloudPanel=(localCloud||remoteCloud)?`<details id="localCloudPanel" style="margin:8px 0;padding:8px;border:1px solid #53d9ff55;border-radius:10px;text-align:left;background:#102338"><summary>${remoteCloud?"ОНЛАЙН-ТЕСТ":"ЛОКАЛЬНЫЙ ТЕСТ"} · облачные сохранения${remoteCloud?'<span data-cloud-clock style="display:block;color:#a8eaff"></span>':''}</summary>${remoteCloud?'<button type="button" class="secondary" data-cloud="yandex" disabled>Войти через Яндекс ID</button><button type="button" class="secondary" data-cloud="yandex-choose" disabled>Выбрать другой аккаунт Яндекса</button><button type="button" class="secondary" data-cloud="google" hidden disabled style="display:none">Войти через Google</button><p data-cloud-provider aria-live="polite">Проверяем доступность входа…</p><p>Вход на сайте выбранного провайдера. Здесь сохраняется идентификатор профиля, не почта.</p><label><input type="checkbox" data-cloud-full> Полный тестовый прогресс (отдельная версия)</label><label style="display:block;margin-top:8px"><input type="checkbox" data-cloud-auto disabled> Автосохранение каждые 15 секунд до выхода</label><p data-cloud-hint role="note"></p><p>Только тестовые валюта и корабли, без прав на платные покупки. Снимки не переносятся в основную игру.</p>':'<p>Только тестовый код из консоли сервера. Не вводите пароль Яндекса или другие реальные данные.</p>'}<input type="password" autocomplete="off" spellcheck="false" maxlength="64" aria-label="Тестовый код входа" style="width:100%;color:#fff;background:#071423"><div style="display:flex;gap:6px;flex-wrap:wrap"><button type="button" class="secondary" data-cloud="login">Войти по тестовому коду</button><button type="button" class="secondary" data-cloud="load" disabled>Проверить облако</button><button type="button" class="secondary" data-cloud="upload" disabled>Сохранить</button><button type="button" class="secondary" data-cloud="restore" disabled>Восстановить</button><button type="button" class="secondary" data-cloud="logout" disabled>Выйти</button></div><p role="status" aria-live="polite"></p></details>`:'';
const cloudScript=(localCloud||remoteCloud)?script(read(remoteCloud?'src/cloud-save/remote-preview-client.mjs':'src/cloud-save/local-cloud-client.mjs').replace(/\bexport /g,''))+'\n'+script(remoteCloud?read('scripts/local-cloud-panel.js').replace('createLocalCloudSession','createRemotePreviewSession').replace('локальном тест-сервере','отдельном HTTPS тест-сервере'):read('scripts/local-cloud-panel.js')):'';
let html=read('index.html').replace('<title>Ловец звёзд</title>',remoteCloud?'<title>Ловец звёзд — онлайн-тест</title>':'<title>Ловец звёзд — автономный тест</title>')
 .replace('<link rel="icon" href="favicon.svg" type="image/svg+xml">','<link rel="icon" href="data:image/svg+xml;base64,'+Buffer.from(read('favicon.svg')).toString('base64')+'">')
 .replace('<link rel="stylesheet" href="styles.css">','<style>'+read('styles.css')+'</style>')
 .replace('<p class="menu-footnote">',(remoteCloud?panel.replace('Автономно, без входа и платежей.','Отдельная онлайн-копия без реальных платежей.'):panel)+cloudPanel+'<p class="menu-footnote">')
 .replace('<script src="world-catalog.js"></script>',()=>script(boot)+'\n'+script(read('world-catalog.js')))
 .replace('<script src="progression.js"></script>',()=>script(read('progression.js')))
 .replace('<script src="game.js"></script>',()=>script(namespaced)+'\n'+script(control)+'\n'+cloudScript);
if(html.includes('<script src=')||html.includes('rel="stylesheet" href='))throw Error('External source remains');
writeFileSync(resolve(process.argv[2]||'star-catcher-portable.html'),html);
