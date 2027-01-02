import {createReleaseProgress,AUTOSAVE_MS} from '../release-progress.mjs';

const labels={yandex:'Яндекс ID',google:'Google'};
const graphics={auto:'Авто',high:'Высокая',balanced:'Баланс',low:'Низкая'};
const hasReturn=location=>{
  const u=new URL(location.href),fragment=new URLSearchParams(u.hash.slice(1));
  return ['auth_ticket','google_ticket','login_error'].some(k=>fragment.has(k)||u.searchParams.has(k));
};
function showSnapshot(doc,target,save,empty){
  target.replaceChildren();
  if(!save){const dd=doc.createElement('dd');dd.textContent=empty;target.append(dd);return;}
  for(const [name,value] of [['Уровни',save.progress.galaxy.completed+' из 8'],['Рекорд',String(save.statistics.bestScore)],
    ['Графика',graphics[save.settings.graphicsQuality]],['Достижения',save.schemaVersion===2?save.statistics.achievements.unlocked.length+' из 6':'Нет в старом снимке']]){
    const dt=doc.createElement('dt'),dd=doc.createElement('dd');dt.textContent=name;dd.textContent=value;target.append(dt,dd);
  }
}

// Inject the client only from the fixed preview bootstrap or a disposable test.
// The preview runtime provides a validated read/apply bridge, not direct storage
// replacement followed by reload. No operation is automatic before alignment.
export function mountReleaseAccountUI({client,bridge,win=globalThis.window,doc=win.document,storage=win.localStorage}){
  const q=id=>doc.getElementById(id);
  const trigger=q('releaseAccountTrigger'),dialog=q('releaseAccountDialog'),body=q('releaseAccountBody');
  const status=q('releaseAccountStatus'),subtitle=q('releaseAccountSubtitle'),identity=q('releaseAccountIdentity');
  const guest=dialog.querySelector('[data-account-view=guest]'),profile=dialog.querySelector('[data-account-view=profile]');
  const button=action=>dialog.querySelector('[data-account-action='+action+']');
  const snapshots=q('releaseAccountSnapshots');
  let busy=false,available={yandex:false,google:false},lastAccount=null,sequence=0,dead=false,started=false,lastNotice='',autosave=null;
  const notices={restored:'Прогресс восстановлен. Резервная копия сохранена на устройстве.',saved:'Прогресс сохранён в облаке.',conflict:'Облачная версия изменилась. Автосохранение остановлено: проверьте облако снова.',
    'write-failed':'Не удалось сохранить. Автосохранение остановлено: проверьте облако снова.',
    'restore-failed':'Не удалось восстановить. Предыдущее состояние возвращено.',
    'rollback-failed':'Восстановление прервано. Не играйте до перезагрузки: резервная копия сохранена.',
    'ownership-changed':'Локальный прогресс принадлежит другому аккаунту. Запись остановлена.',
    'another-tab':'Обнаружено изменение из другой вкладки. Закройте её и обновите страницу.',
    'invalid-local':'Локальный прогресс не прошёл проверку. Запись остановлена.',
    'auto-on':'Автосохранение включено — проверка изменений каждые 15 секунд.',
    'auto-off':'Автосохранение выключено.'};
  const progress=createReleaseProgress({client,storage,bridge,onChange:()=>{if(!dead)render();}});
  const message=text=>{status.textContent=text;};
  const clearSnapshots=()=>{snapshots.hidden=true;q('releaseAccountLocal').replaceChildren();q('releaseAccountCloud').replaceChildren();};
  function render(){
    const account=client.account();
    if(account!==lastAccount){clearSnapshots();lastAccount=account;progress.invalidate();}
    const sync=progress.state();
    const waiting=busy||sync.pending;
    if(sync.auto&&autosave===null)autosave=win.setInterval(()=>{if(!dead&&!busy)void progress.tick();},AUTOSAVE_MS);
    if(!sync.auto&&autosave!==null){win.clearInterval(autosave);autosave=null;}
    if(sync.notice!==lastNotice){lastNotice=sync.notice;if(notices[sync.notice])message(notices[sync.notice]);}
    guest.hidden=!!account;profile.hidden=!account;
    trigger.querySelector('small').textContent=account?(sync.auto?'Автосохранение включено':'Вход выполнен'):'Войти или продолжить без входа';
    subtitle.textContent=account?'Облачный профиль':'Вход не обязателен для игры.';
    identity.textContent=account?'ID · '+account.slice(0,8)+'…'+account.slice(-4):'';
    for(const p of ['yandex','google'])button(p).disabled=busy||started||!available[p]||!!account;
    button('retry').hidden=!!account||busy||started||(available.yandex&&available.google);
    button('retry').disabled=busy;
    button('load').disabled=waiting||!account;button('logout').disabled=busy||!account;
    q('releaseAccountChoices').hidden=!sync.review;
    q('releaseAccountAligned').hidden=!sync.aligned;
    button('restore').disabled=waiting||!sync.canRestore;
    button('adopt').disabled=waiting||!sync.canAdopt;
    q('releaseAccountChoiceNote').textContent=sync.legacyAchievementsBlocked?'В старом облачном снимке нет достижений. Чтобы не потерять локальные достижения и не присвоить их другому аккаунту, восстановление заблокировано. Если это ваши данные, явно сохраните их с устройства в облако.':sync.foreign?'На устройстве есть прогресс другого аккаунта. Его нельзя отправить в это облако. Можно явно восстановить облачный снимок с резервной копией.':(sync.review?.remote.save&&!sync.canRestore&&!sync.blocked?'Восстановление сейчас недоступно: вернитесь в главное меню или проверьте совместимость прогресса.':'Выберите, какой прогресс сохранить. Восстановление заменит перечисленные поля; отправка заменит облачную версию.');
    button('save').disabled=waiting||!sync.aligned;
    button('auto').disabled=waiting||!sync.aligned;
    button('auto').textContent=sync.auto?'Выключить автосохранение':'Включить автосохранение';
    button('auto').setAttribute('aria-pressed',String(sync.auto));
    q('releaseAccountSyncNote').textContent=sync.blocked?'Изменение сохранений недоступно в этой вкладке.':sync.auto?'Автосохранение: каждые 15 секунд, только при изменениях.':sync.aligned?'Снимки согласованы. Автосохранение выключено.':'Сначала сравните сохранения. Автосохранение выключено.';
    let backup=null;try{backup=progress.backup();}catch{}
    button('backup').hidden=!backup;button('backup').disabled=waiting;
    body.setAttribute('aria-busy',String(waiting));
  }
  async function operation(fn){
    if(dead||busy)return;
    const seq=++sequence;busy=true;render();
    const current=()=>!dead&&seq===sequence;
    try{await fn(current);}
    finally{if(current()){busy=false;render();}}
  }
  async function availability(notice=''){
    if(client.account()||started)return;
    available={yandex:false,google:false};
    await operation(async current=>{
      message('Проверяем доступность входа…');
      try{const a=await client.providerAvailability();if(!current())return;available={yandex:a.yandex===true,google:a.google===true};
        message((notice?notice+' ':'')+(available.yandex||available.google?'Выберите доступный способ входа.':'Вход пока недоступен. Можно играть без аккаунта.'));
      }catch{if(current())message((notice?notice+' ':'')+'Не удалось проверить вход. Попробуйте позже или продолжите игру.');}
    });
  }
  function checkSession(){
    if(dead)return;const previous=lastAccount,current=client.account();
    render();
    if(previous&&!current){message('Сеанс завершён. Войдите снова; локальный прогресс не изменён.');if(dialog.open&&!busy)void availability('Сеанс завершён. Локальный прогресс сохранён.');}
  }
  const open=()=>{if(dead||dialog.open)return;dialog.showModal();render();button('close').focus();if(!client.account()&&!busy&&!started)void availability();};
  const close=()=>{if(dialog.open)dialog.close();};
  function onClose(){trigger.focus();}
  async function onClick(event){
    const action=event.target.closest('button[data-account-action]')?.dataset.accountAction;
    if(!action||dead)return;
    if(action==='close'){close();return;}
    if(action==='retry'){await availability();return;}
    if(busy)return;
    if(Object.hasOwn(labels,action)&&available[action]&&!client.account()&&!started){
      await operation(async current=>{
        message('Переходим к '+labels[action]+'…');
        try{await client.start(action,{choose:action==='yandex'});if(current()){started=true;message('Открываем страницу входа. Если переход не произошёл, обновите страницу.');}}
        catch{if(current())message('Не удалось начать вход. Попробуйте ещё раз.');}
      });
    }else if(action==='load'&&client.account()){
      clearSnapshots();
      await operation(async current=>{
        const account=client.account();message('Проверяем облачное сохранение…');
        try{
          const review=await progress.review();if(!current()||client.account()!==account||!review)return;
          const {remote,local}=review;
          showSnapshot(doc,q('releaseAccountLocal'),local,'Не удалось прочитать');
          showSnapshot(doc,q('releaseAccountCloud'),remote.save,'Сохранения ещё нет');
          snapshots.hidden=false;
          message(remote.save?'Облачная версия '+remote.version+'. Ничего не изменено.':'В облаке пока нет прогресса. Локальные данные сохранены.');
        }catch{if(current())message(client.account()?'Не удалось прочитать облако. Локальные данные не изменены.':'Сеанс завершён. Войдите снова.');}
      });
    }else if(['restore','adopt','save','auto','backup'].includes(action)&&client.account()){
      if(button(action).disabled)return;
      if(action==='backup'){
        try{const data=progress.backup();if(!data)return;
          const url=win.URL.createObjectURL(new Blob([data],{type:'application/json'}));
          const link=doc.createElement('a');link.href=url;link.download='star-catcher-progress-backup.json';link.click();win.setTimeout(()=>win.URL.revokeObjectURL(url),2000);
        }catch{message('Не удалось скачать резервную копию.');}return;
      }
      if(action==='auto'){
        try{if(progress.state().auto)progress.disableAuto();else progress.enableAuto();}
        catch{message('Автосохранение не включено. Сначала согласуйте снимки.');}return;
      }
      const question=action==='restore'?'Заменить показанные уровни, рекорд, графику и доступные достижения облачной версией? Предыдущий локальный снимок будет сохранён в резервной копии.':action==='adopt'?'Отправить показанный прогресс устройства в этот аккаунт? Текущая облачная версия будет заменена.':null;
      if(question&&!win.confirm(question))return;
      await operation(async current=>{
        try{
          if(action==='restore')await progress.restore();
          else if(action==='adopt')await progress.adopt();
          else await progress.saveNow();
          if(current()){clearSnapshots();const n=progress.state().notice;if(notices[n])message(notices[n]);}
        }catch{if(current()){clearSnapshots();const n=progress.state().notice;progress.invalidate(n);message(notices[n]??'Данные изменились или операция недоступна. Проверьте облако снова.');}}
      });
    }else if(action==='logout'&&client.account()){
      await operation(async current=>{
        progress.invalidate();clearSnapshots();message('Выходим…');
        try{await client.logout();if(current())message('Вы вышли. Локальный прогресс сохранён.');}
        catch{if(current())message('Локальный сеанс завершён. Серверный сеанс истечёт автоматически.');}
      });
      if(!client.account()){started=false;if(dialog.open)await availability(status.textContent);}
    }
  }
  trigger.addEventListener('click',open);dialog.addEventListener('click',onClick);dialog.addEventListener('close',onClose);
  win.addEventListener('focus',checkSession);doc.addEventListener('visibilitychange',checkSession);
  const timer=win.setInterval(checkSession,5000);
  const storageChange=e=>progress.externalChange(e.key);
  win.addEventListener('storage',storageChange);
  win.addEventListener('pagehide',()=>progress.invalidate(),{once:true});
  render();trigger.hidden=false;
  // Callback exchange is performed once. A failed or cancelled return opens the panel with a retry path.
  const ready=(async()=>{
    if(!hasReturn(win.location))return;
    dialog.showModal();button('close').focus();
    await operation(async current=>{
      message('Завершаем безопасный вход…');
      try{const ok=await client.exchangeFromLocation();if(current())message(ok&&client.account()?'Вход выполнен. Можно проверить облачный прогресс.':'Вход не завершён.');}
      catch{if(current())message('Вход не завершён или истёк. Попробуйте ещё раз.');}
    });
    if(!client.account()&&!dead)await availability(status.textContent);
  })();
  return {ready,destroy(){dead=true;sequence++;win.clearInterval(timer);win.clearInterval(autosave);progress.invalidate();win.removeEventListener('storage',storageChange);trigger.removeEventListener('click',open);dialog.removeEventListener('click',onClick);dialog.removeEventListener('close',onClose);win.removeEventListener('focus',checkSession);doc.removeEventListener('visibilitychange',checkSession);close();trigger.hidden=true;}};
}
