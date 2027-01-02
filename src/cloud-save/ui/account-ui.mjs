import {readSafeLocal} from '../safe-sync.mjs';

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
    ['Графика',graphics[save.settings.graphicsQuality]]]){
    const dt=doc.createElement('dt'),dd=doc.createElement('dd');dt.textContent=name;dd.textContent=value;target.append(dt,dd);
  }
}

// Inject the client only from the fixed preview bootstrap or a disposable test.
// Read-only UI: intentionally no upload, restore, ownership marker or timer writes.
export function mountReleaseAccountUI({client,win=globalThis.window,doc=win.document,storage=win.localStorage}){
  const q=id=>doc.getElementById(id);
  const trigger=q('releaseAccountTrigger'),dialog=q('releaseAccountDialog'),body=q('releaseAccountBody');
  const status=q('releaseAccountStatus'),subtitle=q('releaseAccountSubtitle'),identity=q('releaseAccountIdentity');
  const guest=dialog.querySelector('[data-account-view=guest]'),profile=dialog.querySelector('[data-account-view=profile]');
  const button=action=>dialog.querySelector('[data-account-action='+action+']');
  const snapshots=q('releaseAccountSnapshots');
  let busy=false,available={yandex:false,google:false},lastAccount=null,sequence=0,dead=false,started=false;
  const message=text=>{status.textContent=text;};
  const clearSnapshots=()=>{snapshots.hidden=true;q('releaseAccountLocal').replaceChildren();q('releaseAccountCloud').replaceChildren();};
  function render(){
    const account=client.account();
    if(account!==lastAccount){clearSnapshots();lastAccount=account;}
    guest.hidden=!!account;profile.hidden=!account;
    trigger.querySelector('small').textContent=account?'Вход выполнен':'Войти или продолжить без входа';
    subtitle.textContent=account?'Облачный профиль':'Вход не обязателен для игры.';
    identity.textContent=account?'ID · '+account.slice(0,8)+'…'+account.slice(-4):'';
    for(const p of ['yandex','google'])button(p).disabled=busy||started||!available[p]||!!account;
    button('retry').hidden=!!account||busy||started||(available.yandex&&available.google);
    button('retry').disabled=busy;
    button('load').disabled=busy||!account;button('logout').disabled=busy||!account;
    body.setAttribute('aria-busy',String(busy));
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
          const remote=await client.sync().load();if(!current()||client.account()!==account)return;
          let local=null;try{local=readSafeLocal(storage);}catch{}
          showSnapshot(doc,q('releaseAccountLocal'),local,'Не удалось прочитать');
          showSnapshot(doc,q('releaseAccountCloud'),remote.save,'Сохранения ещё нет');
          snapshots.hidden=false;
          message(remote.save?'Облачная версия '+remote.version+'. Ничего не изменено.':'В облаке пока нет прогресса. Локальные данные сохранены.');
        }catch{if(current())message(client.account()?'Не удалось прочитать облако. Локальные данные не изменены.':'Сеанс завершён. Войдите снова.');}
      });
    }else if(action==='logout'&&client.account()){
      await operation(async current=>{
        clearSnapshots();message('Выходим…');
        try{await client.logout();if(current())message('Вы вышли. Локальный прогресс сохранён.');}
        catch{if(current())message('Локальный сеанс завершён. Серверный сеанс истечёт автоматически.');}
      });
      if(!client.account()){started=false;if(dialog.open)await availability(status.textContent);}
    }
  }
  trigger.addEventListener('click',open);dialog.addEventListener('click',onClick);dialog.addEventListener('close',onClose);
  win.addEventListener('focus',checkSession);doc.addEventListener('visibilitychange',checkSession);
  const timer=win.setInterval(checkSession,5000);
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
  return {ready,destroy(){dead=true;sequence++;win.clearInterval(timer);trigger.removeEventListener('click',open);dialog.removeEventListener('click',onClick);dialog.removeEventListener('close',onClose);win.removeEventListener('focus',checkSession);doc.removeEventListener('visibilitychange',checkSession);close();trigger.hidden=true;}};
}
