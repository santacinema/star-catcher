// Embedded only by the explicit --local-cloud build; not used by the public game.
(function(){
 const panel=document.querySelector('#localCloudPanel'),field=panel.querySelector('input[type=password]'),status=panel.querySelector('[role=status]');
 const buttons=Object.fromEntries(['login','load','upload','restore','logout'].map(id=>[id,panel.querySelector('[data-cloud='+id+']')]));
 const yandex=panel.querySelector('[data-cloud=yandex]'),providerStatus=panel.querySelector('[data-cloud-provider]');
 const fullControl=panel.querySelector('[data-cloud-full]');
 let providerReady=false,session,sync,safeSync,fullSync,snapshot=null,busy=false;
 const full=()=>Boolean(fullControl?.checked);
 const update=()=>{const active=Boolean(session?.account());buttons.login.disabled=busy||active;field.disabled=busy||active;buttons.load.disabled=busy||!active;buttons.upload.disabled=busy||!active||!snapshot;buttons.restore.disabled=busy||!active||!snapshot?.save;buttons.logout.disabled=busy||!active;if(yandex)yandex.disabled=busy||active||!providerReady;if(fullControl)fullControl.disabled=busy;};
 const message=value=>{status.textContent=value;};
 const describe=s=>s.save?`Версия ${s.version} · пройдено этапов: ${s.save.progress.galaxy.completed} · рекорд: ${s.save.statistics.bestScore} · графика: ${s.save.settings.graphicsQuality}`+(full()?` · звёзды: ${s.save.currency.credits} · кристаллы: ${s.save.currency.crystals} · достижения: ${s.save.achievements.unlocked.length}`:''):'Облачного сохранения пока нет (версия 0).';
 const run=fn=>async()=>{if(busy)return;busy=true;update();try{await fn();}catch{snapshot=null;message(session?.account()?'Операция не завершена. Загрузите актуальную версию ещё раз.':'Тестовый вход не выполнен или сессия завершилась.');}finally{busy=false;update();}};
 try{session=createLocalCloudSession();sync=safeSync=createSafeSync({request:session.request});if(fullControl)fullSync=createTestProgressSync({request:session.request});}catch{message('Этот блок доступен только на локальном тест-сервере.');update();buttons.login.disabled=true;return;}
 if(fullControl)fullControl.onchange=()=>{snapshot=null;sync=full()?fullSync:safeSync;message(full()?'Полное тестовое сохранение: нажмите «Проверить облако».':'Карта, рекорд, графика: нажмите «Проверить облако».');update();};
 if(window.previewRestoreResult)message(window.previewRestoreResult);
 buttons.login.onclick=run(async()=>{const code=field.value.trim();field.value='';snapshot=null;const account=await session.login(code);message('Вход: '+account+'. Нажмите «Проверить облако».');});
 buttons.load.onclick=run(async()=>{snapshot=await sync.load();message(describe(snapshot));});
 buttons.upload.onclick=run(async()=>{if(!snapshot)return;flushBestSave();flushAchievementSave();flushShopSave();const local=full()?readTestProgress(previewStorage):readSafeLocal(previewStorage);if(!window.confirm((full()?'Записать полный локальный тестовый прогресс (без платных прав)?':'Записать локальные карту, рекорд и графику в тестовое облако?')+' Текущая версия: '+snapshot.version))return;
  const result=await sync.upload(local,snapshot.version);if(result.conflict){snapshot=null;message('Конфликт версий: другой клиент уже сохранил прогресс. Проверьте облако ещё раз.');return;}
  snapshot={version:result.version,save:local};message('Сохранено в тестовом облаке. '+describe(snapshot));});
 buttons.restore.onclick=run(async()=>{if(!snapshot?.save||!window.confirm('Восстановить '+describe(snapshot)+(full()?'? Тестовая валюта, достижения и улучшения будут заменены. Платные права не изменятся.':'? Локальная валюта и корабли останутся без изменений.')+' После перезагрузки потребуется повторный вход.'))return;
  // Recheck because a different device may have updated or revoked the session.
  const current=await sync.load();if(current.version!==snapshot.version){snapshot=current;message('Облако изменилось. '+describe(snapshot)+' · повторите подтверждение.');return;}
  previewStorage.setItem(full()?'pending-test-progress':'pending-restore',JSON.stringify(current.save));session.clear();location.reload();});
 buttons.logout.onclick=run(async()=>{snapshot=null;await session.logout();message('Вы вышли из тестового аккаунта.');});
 if(yandex){
  yandex.onclick=run(async()=>{await session.startYandex();});
  const returning=location.hash.includes('auth_ticket=')||location.hash.includes('login_error=');
  if(returning){
   panel.open=true;
   // The client scrubs the fragment synchronously before any network call.
   run(async()=>{try{if(await session.exchangeFromLocation())message('Вход через Яндекс выполнен. Нажмите «Проверить облако».');}
   catch{message('Не удалось войти. Повторите вход через Яндекс.');}})();
  }
  session.providers().then(ready=>{providerReady=ready;providerStatus.textContent=ready?'Вход через Яндекс доступен.':'Вход через Яндекс пока не активирован.';update();}).catch(()=>{providerStatus.textContent='Не удалось проверить доступность входа.';});
 }
 update();
})();
