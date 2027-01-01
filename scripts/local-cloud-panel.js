// Embedded only by the explicit --local-cloud build; not used by the public game.
(function(){
 const panel=document.querySelector('#localCloudPanel'),field=panel.querySelector('input[type=password]'),status=panel.querySelector('[role=status]');
 const buttons=Object.fromEntries(['login','load','upload','restore','logout'].map(id=>[id,panel.querySelector('[data-cloud='+id+']')]));
 const yandex=panel.querySelector('[data-cloud=yandex]'),providerStatus=panel.querySelector('[data-cloud-provider]');
 const fullControl=panel.querySelector('[data-cloud-full]');
 const chooseYandex=panel.querySelector('[data-cloud=yandex-choose]');
 const google=panel.querySelector('[data-cloud=google]');
 let googleReady=false,providerReady=false,session,sync,safeSync,fullSync,snapshot=null,busy=false;
 const auto=panel.querySelector('[data-cloud-auto]'),hint=panel.querySelector('[data-cloud-hint]');
 const clock=panel.querySelector('[data-cloud-clock]');
 let expired=false;
 function showTime(){
  if(!clock)return;
  const until=session?.expiresAt?.();
  clock.textContent=until?'Аккаунт · вход до '+new Date(until).toLocaleTimeString('ru-RU')+(auto.checked?' · автосохранение включено':''):expired?'Сеанс завершён · войдите снова':'';
 }
 let aligned=false,wasActive=false,changedElsewhere=false;
 const pause=()=>{aligned=false;if(auto)auto.checked=false;};
 const full=()=>Boolean(fullControl?.checked);
 // A local opaque account ID is advisory only, never a credential or a server authorization source.
 const OWNER_KEY='cloud-progress-owner';
 const owner=()=>{try{return previewStorage.getItem?.(OWNER_KEY)??null;}catch{return null;}};
 const foreign=()=>{const id=session?.account(),previous=owner();return Boolean(id&&previous&&previous!==id);};
 const rememberOwner=()=>{const id=session?.account();if(typeof id!=='string')return false;
  try{previewStorage.setItem(OWNER_KEY,id);return owner()===id;}catch{return false;}};

 const update=()=>{const active=Boolean(session?.account());buttons.login.disabled=busy||active;field.disabled=busy||active;buttons.load.disabled=busy||!active;buttons.upload.disabled=busy||!active||!snapshot;buttons.restore.disabled=busy||!active||!snapshot?.save;buttons.logout.disabled=busy||!active;if(yandex)yandex.disabled=busy||active||!providerReady;if(chooseYandex)chooseYandex.disabled=busy||!providerReady;if(google){google.disabled=busy||active||!googleReady;google.hidden=!googleReady;if(google.style)google.style.display=googleReady?'':'none';}if(fullControl)fullControl.disabled=busy;
 if(auto){
  auto.disabled=busy||!active||!full()||!aligned;
  if(!active){pause();snapshot=null;}
  if(providerReady||googleReady)providerStatus.textContent=active?'Вы вошли.':'Выберите доступный способ входа для доступа к сохранениям.';
  hint.textContent=!active?'Сейчас прогресс хранится на этом устройстве.':!full()?'Выбран перенос карты, рекорда и графики.':foreign()?'На устройстве сохранён прогресс другого аккаунта. Выберите восстановление или отдельно подтвердите перенос.':!snapshot?'Нажмите «Проверить облако».':!aligned?'Автосохранение приостановлено. Сравните данные перед ручным сохранением или восстановлением.':auto.checked?'Автосохранение включено. Дождитесь записи перед закрытием игры.':'Можно включить автосохранение для этого сеанса.';
  if(active)expired=false;
  else if(wasActive)expired=true;
  wasActive=active;
  showTime();
 }};
 const message=value=>{status.textContent=value;};
 const describe=s=>s.save?`Версия ${s.version} · пройдено этапов: ${s.save.progress.galaxy.completed} · рекорд: ${s.save.statistics.bestScore} · графика: ${s.save.settings.graphicsQuality}`+(full()?` · звёзды: ${s.save.currency.credits} · кристаллы: ${s.save.currency.crystals} · достижения: ${s.save.achievements.unlocked.length}`:''):'Облачного сохранения пока нет (версия 0).';
 const run=fn=>async()=>{if(busy)return;changedElsewhere=false;busy=true;update();try{await fn();}catch{pause();snapshot=null;message(session?.account()?'Операция не завершена. Загрузите актуальную версию ещё раз.':'Тестовый вход не выполнен или сессия завершилась.');}finally{busy=false;if(changedElsewhere){pause();snapshot=null;message('Данные изменились в другой вкладке. Проверьте облако.');}update();}};
 try{session=createLocalCloudSession();sync=safeSync=createSafeSync({request:session.request});if(fullControl)fullSync=createTestProgressSync({request:session.request});}catch{message('Этот блок доступен только на локальном тест-сервере.');update();buttons.login.disabled=true;return;}
 if(fullControl){fullControl.checked=true;sync=fullSync;auto.checked=false;}
 if(fullControl)fullControl.onchange=()=>{pause();snapshot=null;sync=full()?fullSync:safeSync;message(!session.account()?'Сначала войдите в тестовый аккаунт.':full()?'Полное тестовое сохранение: нажмите «Проверить облако».':'Карта, рекорд, графика: нажмите «Проверить облако».');update();};
 if(window.previewRestoreResult)message(window.previewRestoreResult);
 buttons.login.onclick=run(async()=>{const code=field.value.trim();field.value='';snapshot=null;const account=await session.login(code);message('Вход: '+account+'. Нажмите «Проверить облако».');});
 async function checkCloud(prefix=''){pause();snapshot=await sync.load();
  if(full()&&snapshot.save&&!foreign()){aligned=JSON.stringify(readTestProgress(previewStorage))===JSON.stringify(snapshot.save);}
  message(prefix+describe(snapshot));}
 buttons.load.onclick=run(()=>checkCloud());
 buttons.upload.onclick=run(async()=>{if(!snapshot)return;window.flushPreviewProgress();const local=full()?readTestProgress(previewStorage):readSafeLocal(previewStorage);if(snapshot.save&&(local.progress.galaxy.completed<snapshot.save.progress.galaxy.completed||local.statistics.bestScore<snapshot.save.statistics.bestScore)){
   message('В облаке больше пройденных этапов или выше рекорд. Запись остановлена. '+describe(snapshot));pause();return;
  }
  if(full()&&foreign()&&!window.confirm('Локальный прогресс связан с другим игровым аккаунтом. Вы уверены, что хотите перенести его в текущий аккаунт?'))return;
  const comparison='Устройство · '+describe({version:'локальная',save:local})+'\nОблако · '+describe(snapshot)+'\nПроверьте, что выбрали свой аккаунт. Локальный прогресс общий для этого браузера.\n';
  if(!window.confirm(comparison+(full()?'Записать полный локальный тестовый прогресс (без платных прав)?':'Записать локальные карту, рекорд и графику в тестовое облако?')+' Текущая версия: '+snapshot.version))return;
  const result=await sync.upload(local,snapshot.version);if(result.conflict){pause();snapshot=null;message('Конфликт версий: другой клиент уже сохранил прогресс. Проверьте облако ещё раз.');return;}
  if(changedElsewhere)return;aligned=full()&&rememberOwner();snapshot={version:result.version,save:local};message('Сохранено в тестовом облаке. '+describe(snapshot));});
 buttons.restore.onclick=run(async()=>{if(!snapshot?.save||!window.confirm('Восстановить '+describe(snapshot)+(full()?'? Тестовая валюта, достижения и улучшения будут заменены. Платные права не изменятся.':'? Локальная валюта и корабли останутся без изменений.')+' После перезагрузки потребуется повторный вход.'))return;
  // Recheck because a different device may have updated or revoked the session.
  const current=await sync.load();if(changedElsewhere)return;if(current.version!==snapshot.version){pause();snapshot=current;message('Облако изменилось. '+describe(snapshot)+' · повторите подтверждение.');return;}
  window.flushPreviewProgress();
  previewStorage.setItem(full()?'pending-test-progress':'pending-restore',JSON.stringify(full()?{save:current.save,owner:session.account()}:current.save));session.clear();location.reload();});
 if(fullControl){
  auto.onchange=()=>{if(!aligned||!full()||!session.account()||foreign()||(auto.checked&&!rememberOwner()))pause();update();};
  const tick=run(async()=>{
   if(!auto.checked||!aligned||!full()||!snapshot?.save||!session.account())return;
   if(foreign()){pause();message('Автосохранение остановлено: другой аккаунт.');return;}
   window.flushPreviewProgress();
   const local=readTestProgress(previewStorage);
   if(JSON.stringify(local)===JSON.stringify(snapshot.save))return;
   if(local.progress.galaxy.completed<snapshot.save.progress.galaxy.completed||local.statistics.bestScore<snapshot.save.statistics.bestScore){
    pause();message('Автосохранение остановлено. В облаке больше прогресса.');return;
   }
   const result=await sync.upload(local,snapshot.version);
   if(result.conflict){pause();snapshot=null;message('Прогресс изменился на другом устройстве. Проверьте облако.');return;}
   snapshot={version:result.version,save:local};message('Сохранено автоматически в '+new Date().toLocaleTimeString('ru-RU')+'. '+describe(snapshot));
  });
  const checkExpiry=()=>{
   if(!busy&&wasActive&&!session.account()){pause();snapshot=null;message('Сеанс завершён. Прогресс остался на устройстве. Войдите снова выбранным способом и включите автосохранение после сверки.');update();return true;}
   return false;
  };
  window.setInterval(()=>{if(!busy&&!checkExpiry()&&auto.checked)return tick();},15000);
  window.addEventListener('focus',checkExpiry);
  document.addEventListener?.('visibilitychange',()=>{if(!document.hidden)checkExpiry();});
  window.addEventListener('storage',e=>{
   if(!e.key||e.key.startsWith('https-cloud-preview-v1:')){changedElsewhere=true;pause();snapshot=null;message('Данные изменились в другой вкладке. Проверьте облако.');update();}
  });
 }
 buttons.logout.onclick=run(async()=>{snapshot=null;await session.logout();wasActive=false;expired=false;message('Вы вышли из тестового аккаунта.');});
 if(yandex){
  yandex.onclick=run(async()=>{await session.startYandex();});
  if(google)google.onclick=run(async()=>{if(!googleReady||session.account())return;await session.startGoogle();});
  if(chooseYandex)chooseYandex.onclick=run(async()=>{
   if(session.account()){
    if(!window.confirm('Сменить аккаунт Яндекса? Текущий вход завершится. Локальный прогресс сохранится, а автосохранение потребуется включить заново.'))return;
    window.flushPreviewProgress();pause();snapshot=null;await session.logout();wasActive=false;expired=false;
   }
   await session.startYandex(window,{choose:true});
  });
  const returning=location.hash.includes('auth_ticket=')||location.hash.includes('google_ticket=')||location.hash.includes('login_error=');
  if(returning){
   panel.open=true;
   // The client scrubs the fragment synchronously before any network call.
   run(async()=>{
    try{if(!await session.exchangeFromLocation())return;}
    catch{message('Не удалось войти. Повторите вход.');return;}
    message('Вход выполнен. Проверяем облако…');
    await checkCloud('Вход выполнен. ');
   })();
  }
  (session.providerAvailability?session.providerAvailability():session.providers().then(yandex=>({yandex,google:false}))).then(ready=>{providerReady=ready.yandex;googleReady=ready.google;providerStatus.textContent=providerReady||googleReady?'Выберите способ входа.':'Вход пока не активирован.';update();}).catch(()=>{providerStatus.textContent='Не удалось проверить доступность входа.';});
 }
 update();
})();
