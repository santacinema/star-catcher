(()=>{
'use strict';
const fullscreenButton=document.querySelector('#fullscreenToggle');
function syncFullscreen(){const on=Boolean(document.fullscreenElement);fullscreenButton.setAttribute('aria-pressed',String(on));fullscreenButton.setAttribute('aria-label',on?'Выйти из полноэкранного режима':'Полноэкранный режим');fullscreenButton.title=fullscreenButton.getAttribute('aria-label');fullscreenButton.querySelector('path').setAttribute('d',on?'M9 4v5H4m11-5v5h5m0 6h-5v5M9 20v-5H4':'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5')}
fullscreenButton.addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if(document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen();else fullscreenButton.title='Полноэкранный режим недоступен в этом браузере'}catch(err){fullscreenButton.title='Браузер не разрешил полноэкранный режим'}});
document.addEventListener('fullscreenchange',syncFullscreen);
const canvas=document.querySelector('#game'),ctx=canvas.getContext('2d'),overlay=document.querySelector('#overlay');
const scoreEl=document.querySelector('#score'),scoreStat=scoreEl.closest('.stat'),comboStat=document.querySelector('#combo').closest('.stat'),stageProgressEl=document.querySelector('#stageProgress'),stageFill=document.querySelector('#stageFill'),stageBar=document.querySelector('#stageProgressBar'),timeEl=document.querySelector('#time'),bestEl=document.querySelector('#best'),levelEl=document.querySelector('#level'),livesEl=document.querySelector('#lives'),shieldEl=document.querySelector('#shield'),comboEl=document.querySelector('#combo'),magnetEl=document.querySelector('#magnet');
const headline=document.querySelector('#headline'),message=document.querySelector('#message'),startBtn=document.querySelector('#start'),toast=document.querySelector('#toast');
const W=800,H=500,player={x:361,y:432,w:78,h:42,speed:620},keys={left:false,right:false};let shipTilt=0,shipTiltTarget=0,pointerTiltTimer=0,lastPointerX=null,lastMoveDirection=1,stageElapsed=0,chronometerClock=0;let abilityCooldown=0,abilityActive=0,rushDirection=1;let phoenixShield=true,storeShieldActive=false;// Render the logical 800×500 game at the display's physical pixel density.
function resizeGameCanvas(){const rect=canvas.getBoundingClientRect();if(!rect.width||!rect.height)return;const dpr=Math.min(window.devicePixelRatio||1,2.5);const scale=Math.min(dpr,4096/rect.width,2560/rect.height);const bw=Math.max(1,Math.round(rect.width*scale)),bh=Math.max(1,Math.round(rect.height*scale));if(canvas.width!==bw||canvas.height!==bh){canvas.width=bw;canvas.height=bh}ctx.setTransform(canvas.width/W,0,0,canvas.height/H,0,0);if(typeof draw==='function')requestAnimationFrame(()=>draw())}
const gameCanvasObserver=new ResizeObserver(resizeGameCanvas);gameCanvasObserver.observe(canvas);addEventListener('resize',resizeGameCanvas,{passive:true});resizeGameCanvas();
let items=[],particles=[],score=0,level=1,stageStars=0,levelTimer=0,lives=3,shieldReady=false,magnetTime=0,combo=0,hitCooldown=0,damageFlash=0,timeLeft=30,mode='ready',last=0,spawn=0,bonusClock=0,raf=0,best=0,elapsed=0,scannerPulseClock=0,scannerTarget=null;
const graphicsModes=['auto','high','balanced','low'];
function detectGraphicsTier(){
 const memory=Number(navigator.deviceMemory)||0,cores=Number(navigator.hardwareConcurrency)||0,coarse=matchMedia('(pointer:coarse)').matches;
 if((memory>0&&memory<=3)||(cores>0&&cores<=4))return 'low';
 if((memory>0&&memory<=4)||(coarse&&innerWidth<=520))return 'balanced';
 return 'high';
}
let graphicsQuality='auto';try{const saved=localStorage.getItem('star-catcher-graphics-v1');if(graphicsModes.includes(saved))graphicsQuality=saved}catch{}
function resolvedGraphicsTier(){return graphicsQuality==='auto'?detectGraphicsTier():graphicsQuality}
function graphicsProfile(){const tier=resolvedGraphicsTier();return {tier,particles:tier==='high'?1:tier==='balanced'?.65:.3,glow:tier!=='low'}}
function graphicsCount(base){return Math.max(1,Math.round(base*graphicsProfile().particles))}
function syncGraphicsSettings(){
 const tier=resolvedGraphicsTier(),names={high:'Высокое',balanced:'Сбалансированное',low:'Экономия'};
 document.body.dataset.graphicsTier=tier;
 document.querySelectorAll('[data-graphics-quality]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.graphicsQuality===graphicsQuality)));
 const modeName={auto:'Авто',high:'Высокое',balanced:'Сбалансированное',low:'Экономия'}[graphicsQuality];
 const details={high:'максимум частиц и свечения',balanced:'умеренное количество частиц для плавной игры',low:'сниженная плотность частиц и отключённые фоновые анимации'};
 const summary=document.querySelector('#graphicsSummary');if(summary)summary.textContent='Выбрано: '+modeName+'. Сейчас действует режим «'+names[tier]+'» — '+details[tier]+'.';
}
function setGraphicsQuality(value){
 if(!graphicsModes.includes(value))return;
 graphicsQuality=value;try{localStorage.setItem('star-catcher-graphics-v1',value)}catch{}
 syncGraphicsSettings();particles=[];if(typeof draw==='function')draw();
}
let soundOn=true,effectsOn=!matchMedia('(prefers-reduced-motion: reduce)').matches,audio=null,toastTimer=0,introTimer=0;
const statsEl=document.querySelector('#runStats');let runStats={stars:0,crystals:0,gold:0,bombsHit:0,bombsAvoided:0,missed:0,hearts:0,shields:0,magnets:0,shieldBlocks:0};
const achievementDefs=[{id:'first',name:'Первая звезда',desc:'Поймать первую звезду'},{id:'crystals',name:'Кристаллический охотник',desc:'Собрать 10 кристаллов'},{id:'gold',name:'Золотая коллекция',desc:'Собрать 5 золотых звёзд'},{id:'clean',name:'Без потерь',desc:'Пройти уровень без потери жизни'},{id:'combo',name:'Мастер комбо',desc:'Достичь комбо x3'},{id:'winner',name:'Победитель',desc:'Пройти всю кампанию'}];
let achievementData={unlocked:[],crystals:0,gold:0};let stageDamageTaken=false;
try{const saved=JSON.parse(localStorage.getItem('star-catcher-achievements-v1')||'null');if(saved&&Array.isArray(saved.unlocked))achievementData={unlocked:saved.unlocked.filter(id=>achievementDefs.some(a=>a.id===id)),crystals:Math.max(0,Number(saved.crystals)||0),gold:Math.max(0,Number(saved.gold)||0)}}catch{}
try{best=Number(localStorage.getItem('star-catcher-best')||0)||0}catch{}bestEl.textContent=best;
let collectVoices=[],collectVoiceIndex=0;function prepareCollectVoices(){if(!audio||collectVoices.length)return;for(let i=0;i<12;i++){const osc=audio.createOscillator(),gain=audio.createGain();gain.gain.value=.0001;osc.connect(gain);gain.connect(audio.destination);osc.start();collectVoices.push({osc,gain,busyUntil:0})}}function pooledCollectTone(freq,duration=.1,volume=.05,delay=0){if(!soundOn||!audio||!collectVoices.length)return;const now=audio.currentTime,start=now+delay;for(let i=0;i<collectVoices.length;i++){const index=(collectVoiceIndex+i)%collectVoices.length,v=collectVoices[index];if(v.busyUntil>start)continue;collectVoiceIndex=(index+1)%collectVoices.length;v.busyUntil=start+duration+.01;v.osc.frequency.setValueAtTime(freq,start);v.gain.gain.cancelScheduledValues(start);v.gain.gain.setValueAtTime(.0001,start);v.gain.gain.linearRampToValueAtTime(volume,start+.012);v.gain.gain.exponentialRampToValueAtTime(.0001,start+duration);return}}function audioReady(){if(!soundOn)return;try{audio=audio||new(window.AudioContext||window.webkitAudioContext)();prepareCollectVoices();if(audio.state==='suspended')audio.resume()}catch{}}
function tone(freq,duration=.09,type='sine',volume=.045){if(!soundOn||!audio)return;try{const osc=audio.createOscillator(),gain=audio.createGain();osc.type=type;osc.frequency.setValueAtTime(freq,audio.currentTime);gain.gain.setValueAtTime(volume,audio.currentTime);gain.gain.exponentialRampToValueAtTime(.001,audio.currentTime+duration);osc.connect(gain);gain.connect(audio.destination);osc.start();osc.stop(audio.currentTime+duration)}catch{}}function playComboMilestoneSound(streak){if(!soundOn||!audio)return;const milestone=streak%12||12;const notes=({3:[660,880,990],5:[740,988,1175],8:[880,1175,1320],12:[988,1318,1568]})[milestone];if(!notes)return;try{const now=audio.currentTime;notes.forEach((frequency,index)=>{const osc=audio.createOscillator(),gain=audio.createGain(),start=now+index*.075,end=start+.2;osc.type='sine';osc.frequency.setValueAtTime(frequency,start);gain.gain.setValueAtTime(.0001,start);gain.gain.linearRampToValueAtTime(.026,start+.018);gain.gain.exponentialRampToValueAtTime(.0001,end);osc.connect(gain);gain.connect(audio.destination);osc.start(start);osc.stop(end+.01)})}catch{}}
function playBombImpactSound(shielded=false){if(!soundOn||!audio)return;try{const now=audio.currentTime,duration=.22,master=audio.createGain(),low=audio.createOscillator(),lowGain=audio.createGain(),noise=audio.createBufferSource(),filter=audio.createBiquadFilter(),noiseGain=audio.createGain(),length=Math.ceil(audio.sampleRate*duration),buffer=audio.createBuffer(1,length,audio.sampleRate),data=buffer.getChannelData(0);for(let i=0;i<length;i++){const t=i/audio.sampleRate;data[i]=(Math.random()*2-1)*Math.pow(1-t/duration,2)}master.gain.setValueAtTime(shielded?.24:.3,now);master.gain.exponentialRampToValueAtTime(.001,now+duration);low.type='sine';low.frequency.setValueAtTime(shielded?92:72,now);low.frequency.exponentialRampToValueAtTime(38,now+.17);lowGain.gain.setValueAtTime(shielded?.34:.48,now);lowGain.gain.exponentialRampToValueAtTime(.001,now+.19);filter.type='lowpass';filter.frequency.setValueAtTime(shielded?1050:820,now);filter.frequency.exponentialRampToValueAtTime(260,now+.18);filter.Q.value=.7;noise.buffer=buffer;noiseGain.gain.setValueAtTime(shielded?.2:.27,now);noiseGain.gain.exponentialRampToValueAtTime(.001,now+duration);low.connect(lowGain);lowGain.connect(master);noise.connect(filter);filter.connect(noiseGain);noiseGain.connect(master);master.connect(audio.destination);low.start(now);low.stop(now+.2);noise.start(now);noise.stop(now+duration)}catch{}}
let introEngineNodes=[],introEngineTimer=0;
function stopIntroEngine(){if(!audio||!introEngineNodes.length)return;const now=audio.currentTime;try{const master=introEngineNodes[introEngineNodes.length-1];master.gain.cancelScheduledValues(now);master.gain.setTargetAtTime(.0001,now,.09);const nodes=introEngineNodes.slice();setTimeout(()=>nodes.forEach(node=>{try{node.stop()}catch{}}),420)}catch{}introEngineNodes=[];clearTimeout(introEngineTimer)}
function startIntroEngine(){if(!soundOn||!audio)return;stopIntroEngine();try{const now=audio.currentTime,master=audio.createGain(),low=audio.createBiquadFilter(),air=audio.createBiquadFilter(),whine=audio.createOscillator(),whineGain=audio.createGain();master.gain.setValueAtTime(.0001,now);master.gain.linearRampToValueAtTime(.075,now+.65);master.gain.setValueAtTime(.075,now+1.65);master.gain.exponentialRampToValueAtTime(.0001,now+2.48);low.type='lowpass';low.frequency.setValueAtTime(170,now);low.frequency.linearRampToValueAtTime(260,now+2.3);low.Q.value=.55;air.type='bandpass';air.frequency.setValueAtTime(260,now);air.frequency.exponentialRampToValueAtTime(1050,now+2.25);air.Q.value=.65;const length=Math.ceil(audio.sampleRate*2.55),buffer=audio.createBuffer(1,length,audio.sampleRate),data=buffer.getChannelData(0);for(let i=0;i<length;i++)data[i]=Math.random()*2-1;const noise=audio.createBufferSource(),noiseGain=audio.createGain();noise.buffer=buffer;noiseGain.gain.setValueAtTime(.0001,now);noiseGain.gain.linearRampToValueAtTime(.48,now+.55);noiseGain.gain.setValueAtTime(.48,now+1.7);noiseGain.gain.exponentialRampToValueAtTime(.0001,now+2.48);noise.connect(air);air.connect(noiseGain);noiseGain.connect(master);const sub=audio.createOscillator(),subGain=audio.createGain();sub.type='sine';sub.frequency.setValueAtTime(58,now);sub.frequency.linearRampToValueAtTime(82,now+2.3);subGain.gain.setValueAtTime(.0001,now);subGain.gain.linearRampToValueAtTime(.28,now+.6);subGain.gain.setValueAtTime(.28,now+1.7);subGain.gain.exponentialRampToValueAtTime(.0001,now+2.48);sub.connect(low);low.connect(subGain);subGain.connect(master);whine.type='sine';whine.frequency.setValueAtTime(185,now);whine.frequency.exponentialRampToValueAtTime(330,now+2.25);whineGain.gain.setValueAtTime(.0001,now);whineGain.gain.linearRampToValueAtTime(.045,now+.8);whineGain.gain.exponentialRampToValueAtTime(.0001,now+2.48);whine.connect(whineGain);whineGain.connect(master);master.connect(audio.destination);noise.start(now);noise.stop(now+2.55);sub.start(now);sub.stop(now+2.55);whine.start(now);whine.stop(now+2.55);introEngineNodes=[noise,sub,whine,master];introEngineTimer=setTimeout(()=>{introEngineNodes=[]},2700)}catch{stopIntroEngine()}}
function announce(text,duration=850){toast.textContent=text;toast.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove('show'),duration)}
const gameCatalog=window.STAR_CATCHER_CATALOG;
function validateGameCatalog(catalog){
 if(!catalog||!Array.isArray(catalog.worlds)||!Array.isArray(catalog.levels)||!catalog.worlds.length||!catalog.levels.length)throw new Error('Каталог миров и уровней должен содержать непустые массивы worlds и levels');
 const worldIds=new Set(),levelIds=new Set();
 for(const world of catalog.worlds){
  if(!world||typeof world.id!=='string'||!world.id.trim())throw new Error('У каждого мира должен быть непустой строковый id');
  if(worldIds.has(world.id))throw new Error('Повторяется ID мира: '+world.id);
  worldIds.add(world.id);
  if(typeof world.name!=='string'||!world.name.trim())throw new Error('У мира '+world.id+' отсутствует название');
  if(!world.visual||typeof world.visual!=='object')throw new Error('У мира '+world.id+' отсутствует visual-конфигурация');
  for(const key of ['top','bottom','nebula','accent','ring','kind'])if(typeof world.visual[key]!=='string'||!world.visual[key])throw new Error('У мира '+world.id+' некорректное visual-поле: '+key);
  if(!Array.isArray(world.visual.planet)||world.visual.planet.length!==4||world.visual.planet.some(color=>typeof color!=='string'||!color))throw new Error('У мира '+world.id+' палитра planet должна содержать четыре цвета');
 }
 for(const entry of catalog.levels){
  if(!entry||typeof entry.id!=='string'||!entry.id.trim())throw new Error('У каждого уровня должен быть непустой строковый id');
  if(levelIds.has(entry.id))throw new Error('Повторяется ID уровня: '+entry.id);
  levelIds.add(entry.id);
  if(!worldIds.has(entry.worldId))throw new Error('Уровень '+entry.id+' ссылается на неизвестный мир: '+entry.worldId);
  if(!Number.isFinite(Number(entry.targetStars))||Number(entry.targetStars)<1)throw new Error('У уровня '+entry.id+' должна быть положительная цель targetStars');
  if(!Number.isFinite(Number(entry.durationSeconds))||Number(entry.durationSeconds)<1)throw new Error('У уровня '+entry.id+' должна быть положительная длительность durationSeconds');
 }
 return true;
}
validateGameCatalog(gameCatalog);
const progression=window.STAR_CATCHER_PROGRESSION;
if(!progression||typeof progression.getLevelConfig!=='function')throw new Error('Модуль прогрессии не загружен');
function getWorldForLevel(levelNumber){
 const entry=gameCatalog.levels[Math.max(0,Math.floor(Number(levelNumber)||1)-1)];
 const world=entry&&gameCatalog.worlds.find(candidate=>candidate.id===entry.worldId);
 if(!world)throw new Error('Не найден мир для уровня '+levelNumber);
 return world;
}
function currentLevelConfig(){const entry=gameCatalog.levels[level-1]||gameCatalog.levels[gameCatalog.levels.length-1]||{};return progression.getLevelConfig(level,entry)}
let galaxyCompleted=0,galaxySelectedWorldId=null;
try{
 const savedGalaxy=JSON.parse(localStorage.getItem('star-catcher-galaxy-v1')||'null');
 if(savedGalaxy){
  galaxyCompleted=Math.max(0,Math.min(gameCatalog.levels.length,Number(savedGalaxy.completed)||0));
  galaxySelectedWorldId=typeof savedGalaxy.selectedWorldId==='string'?savedGalaxy.selectedWorldId:null;
 }
 if(achievementData.unlocked.includes('winner'))galaxyCompleted=Math.max(galaxyCompleted,Math.min(5,gameCatalog.levels.length));
}catch{}
function persistGalaxyState(){try{localStorage.setItem('star-catcher-galaxy-v1',JSON.stringify({completed:galaxyCompleted,selectedWorldId:galaxySelectedWorldId}))}catch{}}
function saveGalaxyProgress(completed){
 const previousCompleted=galaxyCompleted;
 galaxyCompleted=Math.max(galaxyCompleted,Math.max(0,Math.min(gameCatalog.levels.length,completed)));
 if(galaxyCompleted>previousCompleted){
  const resumeEntry=gameCatalog.levels[Math.min(galaxyCompleted,gameCatalog.levels.length-1)];
  if(resumeEntry)galaxySelectedWorldId=resumeEntry.worldId;
 }
 persistGalaxyState();
}
function selectGalaxyWorld(worldId){galaxySelectedWorldId=worldId;persistGalaxyState();}
function updateStageProgress(){const target=currentLevelConfig().targetStars;const pct=Math.min(100,stageStars/target*100);stageFill.style.width=pct+'%';stageBar.setAttribute('aria-valuemax',String(target));stageBar.setAttribute('aria-valuenow',String(stageStars));stageBar.setAttribute('aria-valuetext',stageStars+' из '+target+' звёзд');}
function escapeHTML(value){return String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))}
function safeCssColor(value){const color=String(value??'');return /^(#[0-9a-f]{3,8}|rgba?\([\d.,%\s]+\)|hsla?\([\d.,%\s]+\))$/i.test(color)?color:'transparent'}
function renderAchievements(){const list=document.querySelector('#achievementList'),panel=document.querySelector('#achievementPanel');if(!list||!panel)return;list.innerHTML=achievementDefs.map(a=>{const ok=achievementData.unlocked.includes(a.id);return '<div class="achievement '+(ok?'unlocked':'')+'"><b>'+(ok?'🏆 ':'🔒 ')+escapeHTML(a.name)+'</b><small>'+escapeHTML(a.desc)+'</small></div>'}).join('');document.querySelector('#achievementCount').textContent=achievementData.unlocked.length+'/6';panel.classList.add('visible')}
function renderHallOfFame(){const grid=document.querySelector('#hallAchievementGrid');if(!grid)return;const icons={first:'🚀',crystals:'💎',gold:'👑',clean:'🛡️',combo:'⚡',winner:'🌟'};const count=achievementData.unlocked.length,total=achievementDefs.length,percent=Math.round(count/total*100);setHudText(document.querySelector('#hallPercent'),percent+'%');setHudText(document.querySelector('#hallProgressFill'), '');const fill=document.querySelector('#hallProgressFill');if(fill)fill.style.width=percent+'%';grid.innerHTML=achievementDefs.map((a,i)=>{const ok=achievementData.unlocked.includes(a.id);return '<article class="hall-achievement '+(ok?'is-unlocked':'')+'"><div class="hall-medal" aria-hidden="true">'+(ok?icons[a.id]:'🔒')+'</div><div class="hall-achievement-copy"><b>'+escapeHTML(a.name)+'</b><p>'+escapeHTML(a.desc)+'</p><small>'+(ok?'МЕДАЛЬ ПОЛУЧЕНА':'ЕЩЁ НЕ ОТКРЫТО')+'</small></div></article>'}).join('');setHudText(document.querySelector('#recordsBest'),best);setHudText(document.querySelector('#recordsAchievements'),count+' / '+total)}
function renderGalaxyMap(){
 const grid=document.querySelector('#galaxyWorldGrid'),detail=document.querySelector('#galaxyWorldDetail');
 if(!grid)return;
 const total=gameCatalog.levels.length,count=Math.max(0,Math.min(total,Number(galaxyCompleted)||0));
 setHudText(document.querySelector('#galaxyProgressText'),count+' / '+total+' уровней');
 const fill=document.querySelector('#galaxyProgressFill');if(fill)fill.style.width=(total?count/total*100:0)+'%';
 const currentEntry=gameCatalog.levels[Math.min(count,total-1)];
 if(!galaxySelectedWorldId||!gameCatalog.worlds.some(w=>w.id===galaxySelectedWorldId)){
  galaxySelectedWorldId=currentEntry?currentEntry.worldId:(gameCatalog.worlds[0]&&gameCatalog.worlds[0].id);
  persistGalaxyState();
 }
 grid.innerHTML=gameCatalog.worlds.map(world=>{
  const worldLevels=gameCatalog.levels.map((entry,index)=>({entry,index})).filter(item=>item.entry.worldId===world.id);
  if(!worldLevels.length)return '';
  const completedInWorld=worldLevels.filter(item=>item.index<count).length;
  const worldComplete=completedInWorld===worldLevels.length,worldCurrent=worldLevels.some(item=>item.index===count);
  const worldLocked=!worldComplete&&!worldCurrent,state=worldComplete?'is-complete':worldCurrent?'is-current':'is-locked';
  const status=worldComplete?'✓ ПРОЙДЕНА':worldCurrent?'ПРОДОЛЖИТЬ':'🔒 ЗАКРЫТА';
  const selected=galaxySelectedWorldId===world.id?'aria-current="true"':'';
  return '<button type="button" class="galaxy-world '+escapeHTML(state)+'" data-world-id="'+escapeHTML(world.id)+'" style="--world-accent:'+safeCssColor(world.accent)+'" '+(worldLocked?'disabled':'')+' '+selected+'><span class="galaxy-planet" aria-hidden="true">'+(worldLocked?'🔒':escapeHTML(world.icon))+'</span><h3>'+escapeHTML(world.name)+'</h3><p>'+escapeHTML(world.description)+'<br>Этапы: '+completedInWorld+' из '+worldLevels.length+'</p><span class="galaxy-status">'+escapeHTML(status)+'</span></button>';
 }).join('');
 if(detail&&!detail.hidden&&detail.dataset.worldId)renderGalaxyWorldLevels(detail.dataset.worldId);
}
function openGalaxyWorld(worldId){
 const world=gameCatalog.worlds.find(item=>item.id===worldId);
 const worldLevels=gameCatalog.levels.map((entry,index)=>({entry,index})).filter(item=>item.entry.worldId===worldId);
 if(!world||!worldLevels.length)return;
 const count=Math.max(0,Math.min(gameCatalog.levels.length,Number(galaxyCompleted)||0));
 if(worldLevels[0].index>count)return;
 selectGalaxyWorld(worldId);
 const detail=document.querySelector('#galaxyWorldDetail');
 detail.hidden=false;detail.dataset.worldId=worldId;
 document.querySelector('#galaxyDetailTitle').textContent=world.name;
 document.querySelector('#galaxyDetailDescription').textContent=world.description;
 renderGalaxyWorldLevels(worldId);
 detail.scrollIntoView({behavior:'smooth',block:'nearest'});
}
function renderGalaxyWorldLevels(worldId){
 const world=gameCatalog.worlds.find(item=>item.id===worldId),list=document.querySelector('#galaxyWorldLevels');
 if(!world||!list)return;
 const count=Math.max(0,Math.min(gameCatalog.levels.length,Number(galaxyCompleted)||0));
 list.innerHTML=gameCatalog.levels.map((entry,index)=>{
  if(entry.worldId!==worldId)return '';
  const levelNumber=index+1,done=index<count,available=index<=count;
  const state=done?'is-complete':available?'is-current':'is-locked';
  const status=done?'✓ ПРОЙДЕН':available?'СЛЕДУЮЩИЙ УРОВЕНЬ':'🔒 ЗАКРЫТ';
  return '<article class="galaxy-level-card '+escapeHTML(state)+'"><strong>УРОВЕНЬ '+levelNumber+' · '+escapeHTML(status)+'</strong><small>Цель: '+escapeHTML(entry.targetStars)+' звёзд</small><button type="button" class="secondary" data-launch-level="'+levelNumber+'" '+(available?'':'disabled')+'>'+(done?'↻ Переиграть':'🚀 Начать уровень')+'</button></article>';
 }).join('');
}
function launchCampaignLevel(levelNumber){
 const index=Number(levelNumber)-1,entry=gameCatalog.levels[index];
 if(!entry||index>galaxyCompleted)return;
 selectGalaxyWorld(entry.worldId);
 launchSelectedShip(levelNumber);
}
function unlockAchievement(id){if(achievementData.unlocked.includes(id))return;achievementData.unlocked.push(id);try{localStorage.setItem('star-catcher-achievements-v1',JSON.stringify(achievementData))}catch{}renderAchievements();const a=achievementDefs.find(x=>x.id===id);if(a)announce('🏆 ДОСТИЖЕНИЕ: '+a.name,1500);tone(1040,.2,'triangle',.07)}
let achievementSaveTimer;function flushAchievementSave(){clearTimeout(achievementSaveTimer);try{localStorage.setItem('star-catcher-achievements-v1',JSON.stringify(achievementData))}catch{}}function saveAchievementData(){clearTimeout(achievementSaveTimer);achievementSaveTimer=setTimeout(flushAchievementSave,500)}
renderAchievements();
function reset(startLevelNumber=1){abilityCooldown=0;abilityActive=0;lastMoveDirection=1;renderShipAbility();stageElapsed=0;chronometerClock=0;stageDamageTaken=false;runStats={stars:0,crystals:0,gold:0,bombsHit:0,bombsAvoided:0,missed:0,hearts:0,shields:0,magnets:0,shieldBlocks:0};statsEl.classList.remove('visible');statsEl.innerHTML='';score=0;level=Math.max(1,Math.min(gameCatalog.levels.length,Number(startLevelNumber)||1));stageStars=0;renderChronometer();clearTimeout(levelTimer);lives=maxLives()*2;renderLives();shieldReady=false;storeShieldActive=false;phoenixShield=true;magnetTime=0;magnetEl.textContent=currentShip().magnetRadius?'пассивный':'нет';combo=0;comboEl.textContent='—';clearComboTier();shieldEl.textContent='нет';hitCooldown=0;damageFlash=0;levelEl.textContent=String(level);stageProgressEl.textContent='0/'+currentLevelConfig().targetStars;updateStageProgress();renderLives();timeLeft=currentLevelConfig().durationSeconds;timeEl.textContent=String(timeLeft);spawn=0;bonusClock=0;elapsed=0;scannerPulseClock=0;scannerTarget=null;items=[];particles=[];player.x=(W-player.w)/2;scoreEl.textContent='0';timeEl.textContent=String(timeLeft);toast.classList.remove('show')}
function start(startLevelNumber=1){overlay.classList.remove('levelup-mode');audioReady();stopIntroEngine();clearTimeout(introTimer);reset(startLevelNumber);activateStageEquipment();if(selectedSkin==='gold'){phoenixShield=true;shieldEl.textContent='готов · Феникс'}mode='intro';renderChronometer();overlay.hidden=true;const intro=document.querySelector('#launchIntro');document.querySelector('#introWorld').textContent=getWorldForLevel(level).name;intro.hidden=false;intro.classList.remove('active');void intro.offsetWidth;intro.classList.add('active');startIntroEngine();startBtn.textContent='Продолжить';last=0;cancelAnimationFrame(raf);introTimer=setTimeout(()=>{if(mode!=='intro')return;stopIntroEngine();intro.hidden=true;intro.classList.remove('active');mode='playing';last=0;raf=scheduleFrame()},2500)}
function continueLevel(){if(mode!=='levelup')return;abilityCooldown=0;abilityActive=0;renderShipAbility();stageElapsed=0;chronometerClock=0;overlay.classList.remove('levelup-mode');stageDamageTaken=false;phoenixShield=true;clearTimeout(levelTimer);items=[];scannerPulseClock=0;scannerTarget=null;activateStageEquipment();if(selectedSkin==='gold'){shieldReady=true;shieldEl.textContent='готов · Феникс'}stageStars=0;renderChronometer();timeLeft=currentLevelConfig().durationSeconds;timeEl.textContent=String(timeLeft);spawn=0;stageProgressEl.textContent='0/'+currentLevelConfig().targetStars;updateStageProgress();mode='playing';overlay.hidden=true;last=0;raf=scheduleFrame()}
function countStageStar(){if(mode!=='playing')return;stageStars++;const target=currentLevelConfig().targetStars;stageProgressEl.textContent=stageStars+'/'+target;updateStageProgress();if(stageStars>=target){combo=0;comboEl.textContent='—';clearComboTier();if(!stageDamageTaken)unlockAchievement('clean');if(level>=gameCatalog.levels.length){saveGalaxyProgress(gameCatalog.levels.length);unlockAchievement('winner');end('win');return}saveGalaxyProgress(level);level++;levelEl.textContent=level;mode='levelup';overlay.classList.add('levelup-mode');document.querySelector('#levelupKicker').textContent='МИССИЯ ВЫПОЛНЕНА';document.querySelector('#levelRewardCount').textContent=String(stageStars);document.querySelector('#levelupReward').hidden=false;keys.left=keys.right=false;clearTimeout(levelTimer);items=[];lives=maxLives()*2;renderLives();shieldReady=false;storeShieldActive=false;phoenixShield=true;shieldEl.textContent=selectedSkin==='gold'?'готов · Феникс':'нет';magnetTime=0;magnetEl.textContent=currentShip().magnetRadius?'пассивный':'нет';overlay.hidden=false;headline.textContent='УРОВЕНЬ '+(level-1)+' ПРОЙДЕН!';message.textContent='Собрано '+stageStars+' звёзд! Жизни и бонусы восстановлены. Когда будешь готов — нажми «Следующий уровень».';startBtn.textContent='Следующий уровень';tone(990,.24,'triangle',.08)}}
function pause(){if(mode==='playing'){overlay.classList.remove('levelup-mode');document.querySelector('#levelupReward').hidden=true;mode='paused';keys.left=keys.right=false;overlay.hidden=false;headline.textContent='Пауза';message.textContent='Передохни — звёзды подождут.';startBtn.textContent='Продолжить';tone(260,.08)}else if(mode==='paused'){audioReady();mode='playing';overlay.hidden=true;last=0;raf=scheduleFrame()}}
function end(reason='time'){overlay.classList.remove('levelup-mode');document.querySelector('#levelupReward').hidden=true;mode='ended';clearTimeout(levelTimer);keys.left=keys.right=false;overlay.hidden=false;headline.textContent=reason==='lives'?'Жизни закончились!':reason==='win'?'ПОБЕДА! ВСЯ КАМПАНИЯ ПРОЙДЕНА!':'Время вышло!';message.textContent='Итог: '+score+' очков · рекорд: '+best+'. Отличная попытка!';statsEl.innerHTML=[['⭐ Звёзды',runStats.stars],['💎 Кристаллы',runStats.crystals],['🌟 Золотые',runStats.gold],['💣 Бомбы задеты',runStats.bombsHit],['🛡️ Щит спас',runStats.shieldBlocks],['❤️ Сердца',runStats.hearts],['🧲 Магниты',runStats.magnets],['✨ Щиты',runStats.shields],['↗ Бомбы пропущены',runStats.bombsAvoided],['↘ Добыча пропущена',runStats.missed]].map(([label,value])=>'<div class="result-item">'+escapeHTML(label)+' <b>'+escapeHTML(Number(value)||0)+'</b></div>').join('');statsEl.classList.add('visible');renderAchievements();startBtn.textContent='Играть снова';tone(392,.22,'triangle')}
function pulseComboTier(){const tier=combo>=12?4:combo>=8?3:combo>=5?2:0;comboStat.classList.remove('combo-tier-2','combo-tier-3','combo-tier-4');if(tier){comboStat.classList.add('combo-tier-'+tier)}}function clearComboTier(){comboStat.classList.remove('combo-tier-2','combo-tier-3','combo-tier-4')}let bestSaveTimer;function flushBestSave(){clearTimeout(bestSaveTimer);try{localStorage.setItem('star-catcher-best',String(best))}catch{}}function queueBestSave(){clearTimeout(bestSaveTimer);bestSaveTimer=setTimeout(flushBestSave,500)}window.addEventListener('pagehide',()=>{flushBestSave();flushAchievementSave();flushShopSave()});function addScore(baseValue,x,y){combo++;pulseComboTier();if(combo>=6)unlockAchievement('combo');const multiplier=Math.min(3,1+Math.floor(combo/3));const value=baseValue*multiplier;const comboReward=({3:1,5:1,8:2,12:3})[combo]||0;comboEl.textContent=combo>=3?'x'+multiplier+' · '+combo:' '+combo+'/3';score+=value;scoreEl.textContent=score;if(scoreStat){scoreStat.classList.remove('score-pop');scoreStat.classList.add('score-pop')}if(score>best){best=score;bestEl.textContent=best;queueBestSave()}if(comboReward)awardCredits(comboReward);if(!mobileCollectEffects)burst(x,y,value===3?'#5ee7ff':'#ffe27a',value===3?18:12);collectSparkle(x,y,value);if(combo>=3&&[3,5,8,0].includes(combo%12)){const notes=({3:[660,880,990],5:[740,988,1175],8:[880,1175,1320],0:[988,1318,1568]})[combo%12];notes.forEach((n,i)=>pooledCollectTone(n,.2,.026,i*.075))}else pooledCollectTone(value===3?880:660,.1,.055);if(mode==='playing'){const baseMessage=multiplier>1?'КОМБО x'+multiplier+' · +'+value:(baseValue===3?'+3 КРИСТАЛЛ!':'+1 ЗВЕЗДА');announce(comboReward?'БОНУС КОМБО! +'+comboReward+' ⭐ · '+baseMessage:baseMessage)}}
function currentShip(){return skinDefs.find(s=>s.id===selectedSkin)||skinDefs[0]}const abilityButton=document.querySelector('#shipAbilityButton');function renderShipAbility(){if(!abilityButton)return;const id=currentShip().id,active=['shadowGhost','starGuardian','astralTitan'].includes(id);abilityButton.hidden=!active;if(!active)return;const cooling=abilityCooldown>0,ready=!cooling&&mode==='playing',titan=id==='astralTitan';abilityButton.classList.toggle('ability-ready',ready);abilityButton.classList.toggle('ability-guardian',id==='starGuardian');abilityButton.classList.toggle('ability-titan',titan);abilityButton.disabled=!ready;abilityButton.querySelector('.ability-icon').textContent=titan?'✦':id==='shadowGhost'?'🛡':'✧';abilityButton.querySelector('b').textContent=titan?'АПОКАЛИПСИС':id==='shadowGhost'?'ОБОЛОЧКА':'ИМПУЛЬС';abilityButton.querySelector('small').textContent=cooling?Math.ceil(abilityCooldown)+' СЕК.':mode==='playing'?'ГОТОВО · E':mode==='intro'?'ПРИГОТОВЬТЕСЬ':mode==='paused'?'ПАУЗА':'ВОЙТИ В ИГРУ';abilityButton.setAttribute('aria-label',(titan?'Звёздный апокалипсис':id==='shadowGhost'?'Фантомная оболочка':'Импульс')+(cooling?' · перезарядка '+Math.ceil(abilityCooldown)+' секунд':ready?' · готово':' · доступно во время игры'))}function activateShipAbility(){if(mode!=='playing'||abilityCooldown>0||!['shadowGhost','starGuardian','astralTitan'].includes(currentShip().id))return;const id=currentShip().id,stats=shipAbilityStats(id);abilityCooldown=stats.cooldown;abilityActive=stats.duration;if(id==='astralTitan')setHudText(shieldEl,'активен · Титан');if(id==='shadowGhost'){announce('ФАНТОМНАЯ ОБОЛОЧКА АКТИВИРОВАНА!',1000);burst(player.x+player.w/2,player.y+player.h/2,'#39d98a',18);tone(520,.12,'triangle',.045)}else if(id==='astralTitan'){announce('ЗВЁЗДНЫЙ АПОКАЛИПСИС · ЛУЧ · МАГНИТ · ЩИТ!',1500);for(let i=0;i<4;i++){const a=i/4*Math.PI*2;particles.push({kind:'ring',x:player.x+player.w/2,y:player.y+player.h/2,r:10+i*8,growth:125,life:.7,max:.7,color:i%2?'#ffe5a0':'#62efff'})}burst(player.x+player.w/2,player.y+player.h/2,'#62efff',26);tone(660,.12,'sine',.06);setTimeout(()=>tone(990,.18,'triangle',.05),90)}else{announce('ИМПУЛЬС ЗВЁЗД АКТИВИРОВАН!',1000);for(let i=0;i<12;i++){const a=i/12*Math.PI*2;particles.push({kind:'ring',x:player.x+player.w/2,y:player.y+player.h/2,r:12+i*2,growth:90,life:.55,max:.55,color:'#62eaff'})}tone(880,.16,'sine',.055)}renderShipAbility()}let abilityTouchActivatedAt=0;abilityButton.addEventListener('pointerdown',e=>{if(e.pointerType!=='touch')return;if(e.cancelable)e.preventDefault();abilityTouchActivatedAt=Date.now();activateShipAbility()});abilityButton.addEventListener('click',()=>{if(Date.now()-abilityTouchActivatedAt<800)return;activateShipAbility()});function maxLives(){return currentShip().lives||3}function renderLives(){livesEl.textContent=Array.from({length:maxLives()},(_,i)=>{const hp=lives-i*2;return hp>=2?'♥':hp===1?'♥½':'♡'}).join(' ')}function collectHeart(x,y){if(lives<maxLives()*2){lives=Math.min(maxLives()*2,lives+2);renderLives();announce('ДОПОЛНИТЕЛЬНАЯ ЖИЗНЬ! +1');tone(880,.2,'sine',.07);burst(x,y,'#ff5d9e',20)}else{announce('СЕРДЦЕ ВПРОК: +2 ОЧКА');addScore(2,x,y)}}function loseLife(label='-1 ЖИЗНЬ!',fromBomb=false){if(hitCooldown>0||mode!=='playing'||(currentShip().id==='shadowGhost'&&abilityActive>0))return;stageDamageTaken=true;combo=0;comboEl.textContent='—';clearComboTier();hitCooldown=.9;damageFlash=.24;impactEffect(player.x+player.w/2,player.y+player.h/2,'#ff465e',1.05);const damage=currentShip().damageTaken||2;lives=Math.max(0,lives-damage);renderLives();const damageLabel=currentShip().damageTaken===1?'БРОНЯ! -½ СЕРДЦА':label;announce(lives?damageLabel:'ПОСЛЕДНЯЯ ЖИЗНЬ ПОТЕРЯНА!',1200);if(fromBomb)playBombImpactSound(false);else tone(lives?220:130,.18,'sawtooth',.055);if(lives===0)end('lives')}
function burst(x,y,color,count){if(!effectsOn)return;count=graphicsCount(count);for(let i=0;i<count;i++){const a=Math.PI*2*i/count,s=55+Math.random()*125;particles.push({x,y,vx:Math.cos(a)*s,vy:Math.sin(a)*s,life:.45+Math.random()*.25,max:.7,color,r:2+Math.random()*3})}}
function impactEffect(x,y,color='#ff465e',power=1){if(!effectsOn)return;const life=.34;particles.push({kind:'ring',x,y,r:7,growth:210*power,life,max:life,color});particles.push({kind:'ring',x,y,r:3,growth:125*power,life:.24,max:.24,color:'#ffffff'});for(let i=0,n=graphicsCount(16);i<n;i++){const a=Math.PI*2*i/n+(Math.random()-.5)*.16,s=(90+Math.random()*180)*power;particles.push({x,y,vx:Math.cos(a)*s,vy:Math.sin(a)*s,life:.3+Math.random()*.22,max:.52,color:i%4===0?'#ffffff':color,r:1.8+Math.random()*2.2})}}
function shieldPulse(){if(!effectsOn)return;const x=player.x+player.w/2,y=player.y+player.h/2;for(let i=0;i<3;i++)particles.push({kind:'ring',x,y,r:12+i*7,growth:190+i*45,life:.42+i*.08,max:.42+i*.08,color:i===1?'#ffffff':'#45cfff'});for(let i=0,n=graphicsCount(12);i<n;i++){const a=Math.PI*2*i/n,s=65+Math.random()*65;particles.push({x,y,vx:Math.cos(a)*s,vy:Math.sin(a)*s,life:.35,max:.35,color:i%3?'#45cfff':'#ffffff',r:2})}}function spawnItem(){const config=currentLevelConfig(),pity=Math.min(.12,Math.max(0,(bonusClock-8)*.02)),bombLevelBonus=Math.floor((level-1)/5)*.001,roll=Math.random(),type=roll<.02?'gold':roll<.10+pity*.25?'heart':roll<.16+pity*.5?'magnet':roll<.24+pity*.75?'shield':roll<.38+pity*.75+bombLevelBonus?'bomb':roll<Math.min(.60+pity*.75+bombLevelBonus,.48+elapsed*.003+pity*.75+bombLevelBonus)?'crystal':'star';if(type==='gold'||type==='heart'||type==='magnet'||type==='shield')bonusClock=0;items.push({type,x:24+Math.random()*(W-48),y:-24,v:120+Math.random()*35+Math.min(35,elapsed*.45)+config.speedBonus,r:type==='crystal'?15:13,spin:Math.random()*6})}
const spaceLayers=Array.from({length:3},(_,layer)=>Array.from({length:35+layer*16},(_,i)=>({x:(i*137.51+layer*71)%W,y:(i*79.37+layer*43)%H,r:.35+layer*.35+(i%4)*.18,phase:i*1.73+layer,speed:8+layer*15})));

function drawStageAtmosphere(){
 const w=getWorldForLevel(level).visual,phase=elapsed;
 const bg=ctx.createLinearGradient(0,0,0,H);bg.addColorStop(0,w.top);bg.addColorStop(1,w.bottom);ctx.fillStyle=bg;ctx.fillRect(0,0,W,H);
 const nx=560+Math.sin(phase*.035)*24,ny=175+Math.cos(phase*.027)*16;
 const neb=ctx.createRadialGradient(nx,ny,8,nx,ny,390);neb.addColorStop(0,w.nebula+'88');neb.addColorStop(.42,w.nebula+'35');neb.addColorStop(1,w.bottom+'00');ctx.fillStyle=neb;ctx.fillRect(0,0,W,H);
 const px=w.kind==='core'?680:684,py=w.kind==='fire'?145:158,pr=w.kind==='core'?126:112;
 ctx.save();ctx.globalAlpha=.72;ctx.beginPath();ctx.ellipse(px,py+8,pr*1.48,pr*.34,-.24,0,Math.PI*2);ctx.strokeStyle=w.ring;ctx.lineWidth=w.kind==='ice'?5:8;ctx.shadowColor=w.ring;ctx.shadowBlur=14;ctx.stroke();ctx.restore();
 const planet=ctx.createRadialGradient(px-pr*.38,py-pr*.42,5,px,py,pr);w.planet.forEach((c,i)=>planet.addColorStop([0,.22,.62,1][i],c));
 ctx.save();ctx.globalAlpha=1;ctx.beginPath();ctx.arc(px,py,pr,0,Math.PI*2);ctx.fillStyle=planet;ctx.fill();
 ctx.globalAlpha=.3;ctx.strokeStyle=w.accent;ctx.lineWidth=2;ctx.beginPath();ctx.arc(px,py,pr*.88,-1.2,1.15);ctx.stroke();
 if(w.kind==='crystal'){ctx.globalAlpha=.42;ctx.strokeStyle='#f0d7ff';ctx.lineWidth=2;for(let i=0;i<5;i++){const x=px-65+i*29;ctx.beginPath();ctx.moveTo(x,py+35);ctx.lineTo(x+10,py-35-(i%2)*18);ctx.lineTo(x+23,py+35);ctx.stroke()}}
 else if(w.kind==='fire'){ctx.globalAlpha=.35;ctx.strokeStyle='#ffcb73';ctx.lineWidth=3;for(let i=0;i<3;i++){ctx.beginPath();ctx.ellipse(px,py,pr*(.58+i*.12),pr*(.25+i*.06),phase*.08+i*.7,0,Math.PI*2);ctx.stroke()}}
 else if(w.kind==='ice'){ctx.globalAlpha=.42;ctx.strokeStyle='#d9ffff';ctx.lineWidth=2;for(let i=0;i<6;i++){const a=i*Math.PI/3;ctx.beginPath();ctx.moveTo(px+Math.cos(a)*25,py+Math.sin(a)*25);ctx.lineTo(px+Math.cos(a)*pr*.82,py+Math.sin(a)*pr*.82);ctx.stroke()}}
 else if(w.kind==='core'){ctx.globalAlpha=.35;ctx.strokeStyle='#fff0b0';ctx.lineWidth=2;for(let i=0;i<4;i++){ctx.beginPath();ctx.arc(px,py,pr*(1.12+i*.13),phase*.12+i,phase*.12+i+Math.PI*1.25);ctx.stroke()}}
 else if(w.kind==='comet'){ctx.globalAlpha=.32;ctx.strokeStyle='#d9fff8';ctx.lineWidth=2;for(let i=0;i<7;i++){const a=-1.05+i*.12;ctx.beginPath();ctx.moveTo(px+Math.cos(a)*pr*.25,py+Math.sin(a)*pr*.25);ctx.quadraticCurveTo(px+Math.cos(a)*pr*.7+18,py+Math.sin(a)*pr*.7-18,px+Math.cos(a)*pr*1.16,py+Math.sin(a)*pr*1.16);ctx.stroke()}}
 ctx.restore();
 // Draw the near half of the orbital ring over the opaque planet.
 ctx.save();ctx.globalAlpha=.92;ctx.strokeStyle=w.ring;ctx.lineWidth=w.kind==='ice'?5:8;ctx.shadowColor=w.ring;ctx.shadowBlur=14;ctx.beginPath();ctx.ellipse(px,py+8,pr*1.48,pr*.34,-.24,0,Math.PI);ctx.stroke();ctx.restore();
 for(let i=0;i<65;i++){ctx.globalAlpha=.16+(i%5)*.09;ctx.fillStyle=i%7===0?w.accent:'#e8f2ff';const x=i*137%W,y=(i*71+phase*(3+i%3))%H,size=i%9===0?3:2;ctx.fillRect(x,y,size,size)}ctx.globalAlpha=1;
 if(effectsOn){ctx.save();for(const layer of spaceLayers)for(const p of layer){const y=(p.y+phase*p.speed)%H;ctx.globalAlpha=.1+.1*(1+Math.sin(phase*1.4+p.phase));ctx.fillStyle=p.phase%3<1?w.accent:'#e6edff';ctx.beginPath();ctx.arc(p.x,y,p.r,0,Math.PI*2);ctx.fill()}ctx.restore()}
 if(w.kind==='crystal'||w.kind==='ice'){ctx.save();ctx.globalAlpha=.18;ctx.strokeStyle=w.accent;ctx.lineWidth=2;for(let i=0;i<7;i++){const x=35+i*112+(i%2)*22,y=370+(i%3)*34;ctx.beginPath();ctx.moveTo(x,y+24);ctx.lineTo(x+8,y-18-(i%2)*12);ctx.lineTo(x+19,y+24);ctx.stroke()}ctx.restore()}
 if(w.kind==='fire'){ctx.save();ctx.globalAlpha=.14;ctx.strokeStyle='#ff8955';ctx.lineWidth=2;for(let i=0;i<4;i++){const x=100+i*190;ctx.beginPath();ctx.arc(x,500,90+i*12,Math.PI*1.12,Math.PI*1.82);ctx.stroke()}ctx.restore()}
 if(w.kind==='core'){ctx.save();const glow=ctx.createRadialGradient(400,250,10,400,250,250);glow.addColorStop(0,'#ffb6df22');glow.addColorStop(1,'#ffb6df00');ctx.fillStyle=glow;ctx.fillRect(0,0,W,H);ctx.restore()}
 // Rare decorative constellations: four original star patterns, shown one at a time.
 if(effectsOn){
  const secretTime=(elapsed-32)%47;
  if(secretTime>=0&&secretTime<5.4){
   const patterns=[
    {points:[[142,178],[166,130],[198,160],[226,104],[252,151],[284,121],[309,176]],bright:3,color:'#9de4ff',glow:'#69d9ff'},
    {points:[[226,96],[250,126],[278,150],[250,174],[226,204],[202,174],[174,150],[202,126]],bright:4,color:'#c8b5ff',glow:'#a58aff'},
    {points:[[154,164],[184,145],[211,151],[237,119],[264,133],[292,105],[310,139]],bright:5,color:'#ffe3a1',glow:'#ffc76b'},
    {points:[[166,151],[190,119],[220,137],[226,178],[258,137],[288,119],[306,151]],bright:3,color:'#ffc4e8',glow:'#ff8bd2'}
   ];
   const patternIndex=Math.floor((elapsed-32)/47)%patterns.length;
   const pattern=patterns[patternIndex],points=pattern.points;
   const fade=Math.min(1,secretTime/.8,(5.4-secretTime)/1.1);
   ctx.save();ctx.globalCompositeOperation='lighter';
   const twinkle=.82+.18*Math.sin(elapsed*3.1);
   ctx.globalAlpha=Math.max(0,fade)*.72*twinkle;
   ctx.strokeStyle=pattern.color;ctx.lineWidth=1.35;ctx.shadowColor=pattern.glow;ctx.shadowBlur=10;
   ctx.beginPath();points.forEach((p,i)=>{if(i===0)ctx.moveTo(p[0],p[1]);else ctx.lineTo(p[0],p[1])});ctx.stroke();
   points.forEach((p,i)=>{const pulse=.75+.25*Math.sin(elapsed*4.2+i*1.7),bright=i===pattern.bright;ctx.globalAlpha=Math.max(0,fade)*(.58+.32*pulse);ctx.fillStyle=bright?'#fff6c7':pattern.color;ctx.shadowBlur=bright?19:11;ctx.beginPath();ctx.arc(p[0],p[1],bright?3.2:2.1,0,Math.PI*2);ctx.fill();if(bright){ctx.globalAlpha*=.55;ctx.strokeStyle='#fff0bb';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(p[0]-7,p[1]);ctx.lineTo(p[0]+7,p[1]);ctx.moveTo(p[0],p[1]-7);ctx.lineTo(p[0],p[1]+7);ctx.stroke()}});
   ctx.restore();
  }
 }
 // Decorative meteor shower; it never creates collidable objects or affects game rules.
 if(effectsOn){
  const eventTime=(elapsed-16)%28;
  if(eventTime>=0&&eventTime<4){
   ctx.save();ctx.globalCompositeOperation='lighter';
   for(let i=0;i<4;i++){
    const progress=(eventTime-i*.62)/2.8;
    if(progress<0||progress>1)continue;
    const x=92+i*174+progress*390,y=42+i*34+progress*225;
    const tail=ctx.createLinearGradient(x-72,y-42,x,y);
    tail.addColorStop(0,w.accent+'00');tail.addColorStop(.72,w.accent+'66');tail.addColorStop(1,'#ffffff');
    ctx.strokeStyle=tail;ctx.lineWidth=2.2;ctx.shadowColor=w.accent;ctx.shadowBlur=13;
    ctx.beginPath();ctx.moveTo(x-72,y-42);ctx.lineTo(x,y);ctx.stroke();
    ctx.fillStyle='#ffffff';ctx.shadowBlur=16;ctx.beginPath();ctx.arc(x,y,2.1,0,Math.PI*2);ctx.fill();
   }
   ctx.restore();
  }
 }
}
// Comet-belt signature: slow, translucent tails and drifting ice dust; purely decorative.
function drawCometAtmosphere(){
 if(getWorldForLevel(level).visual.kind==='comet'&&effectsOn){
  ctx.save();ctx.globalCompositeOperation='lighter';
  // Distant frozen orbital arcs: decorative only, fixed canvas coordinates.
  ctx.lineWidth=1;
  for(let i=0;i<3;i++){
   const cx=W*(.76+i*.07),cy=H*(.16+i*.045),rx=W*(.14+i*.055),ry=H*(.07+i*.025);
   ctx.globalAlpha=.07+i*.025;ctx.strokeStyle=i===1?'#e7fff8':'#80E7D7';
   ctx.beginPath();ctx.ellipse(cx,cy,rx,ry,-.35,Math.PI*.08,Math.PI*1.72);ctx.stroke();
  }
  ctx.globalAlpha=1;
  // Three larger ice comets with faceted nuclei and long translucent tails.
  for(let i=0;i<3;i++){
   const x=((W*(.18+i*.34)+elapsed*(7+i*2))%(W+180))-90;
   const y=H*(.17+i*.14)+Math.sin(elapsed*.22+i*2.1)*H*.025;
   const r=7+i*2.4,angle=-.28+i*.08,tailLength=68+i*22;
   ctx.save();ctx.translate(x,y);ctx.rotate(angle);
   const tail=ctx.createLinearGradient(-r,0,-tailLength,0);
   tail.addColorStop(0,'#eaffffcc');tail.addColorStop(.24,'#80E7D788');tail.addColorStop(1,'#80E7D700');
   ctx.fillStyle=tail;ctx.shadowColor='#80E7D7';ctx.shadowBlur=15;
   ctx.beginPath();ctx.moveTo(-r*.45,-r*.55);ctx.quadraticCurveTo(-tailLength*.48,-r*.9,-tailLength,0);ctx.quadraticCurveTo(-tailLength*.45,r*.55,-r*.45,r*.55);ctx.closePath();ctx.fill();
   ctx.shadowBlur=18;
   const ice=ctx.createRadialGradient(-r*.3,-r*.35,1,0,0,r*1.35);
   ice.addColorStop(0,'#ffffff');ice.addColorStop(.28,'#d9fff8');ice.addColorStop(.68,'#79cfc9');ice.addColorStop(1,'#276b82');
   ctx.fillStyle=ice;ctx.beginPath();ctx.arc(0,0,r,0,Math.PI*2);ctx.fill();
   ctx.shadowBlur=0;ctx.strokeStyle='#eaffffcc';ctx.lineWidth=1;
   ctx.beginPath();ctx.moveTo(-r*.72,-r*.12);ctx.lineTo(-r*.08,-r*.82);ctx.lineTo(r*.62,-r*.28);ctx.lineTo(r*.2,r*.66);ctx.closePath();ctx.stroke();
   ctx.fillStyle='#ffffffaa';ctx.beginPath();ctx.moveTo(-r*.08,-r*.82);ctx.lineTo(r*.62,-r*.28);ctx.lineTo(-r*.02,-r*.12);ctx.closePath();ctx.fill();
   ctx.restore();
  }
  for(let i=0;i<4;i++){
   const travel=(elapsed*(18+i*3)+i*173)%(W+260),x=W+90-travel,y=92+i*112+Math.sin(elapsed*.42+i*1.7)*24;
   const length=112+i*24,tail=ctx.createLinearGradient(x,y,x+length,y-length*.34);
   tail.addColorStop(0,'#eaffff');tail.addColorStop(.18,'#80E7D7bb');tail.addColorStop(1,'#80E7D700');
   ctx.strokeStyle=tail;ctx.lineWidth=2.2+i*.45;ctx.shadowColor='#80E7D7';ctx.shadowBlur=12;
   ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(x+length*.48,y-length*.16,x+length,y-length*.34);ctx.stroke();
   ctx.fillStyle='#f2ffff';ctx.globalAlpha=.72;ctx.beginPath();ctx.arc(x,y,2.1+i*.25,0,Math.PI*2);ctx.fill();ctx.globalAlpha=1;
  }
  for(let i=0;i<24;i++){const x=(i*173+elapsed*(5+i%4))%W,y=(i*97+elapsed*(8+i%3))%H;ctx.globalAlpha=.12+(i%4)*.045;ctx.fillStyle=i%3===0?'#ffffff':'#80E7D7';ctx.beginPath();ctx.arc(x,y,.8+(i%3)*.45,0,Math.PI*2);ctx.fill()}
  // Parallax ice debris: background-only polygons, deliberately separate from collectible items.
  ctx.save();
  for(let layer=0;layer<3;layer++){
   const count=layer===0?9:layer===1?7:5,speed=layer===0?5:layer===1?11:19,alpha=layer===0?.12:layer===1?.2:.3;
   for(let i=0;i<count;i++){
    const seed=i*97+layer*43,travel=(elapsed*speed+seed*13)%(W+100),x=W+45-travel;
    const y=(seed*31+Math.sin(elapsed*.18+seed)*18)%(H*.78)+H*.08;
    const size=(2.2+(seed%5)*.8)*(layer+1)*.55,rot=elapsed*(.08+layer*.035)+seed;
    ctx.save();ctx.translate(x,y);ctx.rotate(rot);ctx.globalAlpha=alpha;
    ctx.fillStyle=layer===0?'#d8fff9':layer===1?'#9ceadf':'#eaffff';
    ctx.strokeStyle='#eaffff';ctx.lineWidth=.7;
    ctx.beginPath();ctx.moveTo(-size*.8,-size*.35);ctx.lineTo(size*.25,-size);ctx.lineTo(size,.15*size);ctx.lineTo(-size*.2,size*.7);ctx.closePath();ctx.fill();ctx.stroke();
    ctx.restore();
   }
  }
  ctx.restore();
  // Each expedition stage has its own decorative identity. These overlays never affect gameplay.
  if(level===6){
   // Level 6 — entry: a broad icy approach stream and sparse angular fragments.
   ctx.save();ctx.globalAlpha=.24;ctx.strokeStyle='#a8fff0';ctx.lineWidth=1.4;
   for(let i=0;i<5;i++){
    const drift=(elapsed*(15+i*2)+i*137)%(W+180),x=W+70-drift,y=H*(.22+i*.105)+Math.sin(elapsed*.35+i)*13;
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+38,y-17);ctx.lineTo(x+62,y-13);ctx.stroke();
   }
   ctx.restore();
  }else if(level===7){
   // Level 7 — ancient orbits: a denser orbital mechanism around the distant planet.
   ctx.save();ctx.globalAlpha=.22;ctx.strokeStyle='#a4f6e8';ctx.lineWidth=1.5;
   for(let i=0;i<4;i++){
    const a=elapsed*(.035+i*.009)+i*.7;
    ctx.beginPath();ctx.ellipse(W*.73,H*.25,W*(.18+i*.035),H*(.09+i*.022),-.34+a*.025,a,a+Math.PI*1.52);ctx.stroke();
   }
   for(let i=0;i<9;i++){
    const a=elapsed*(.12+i%3*.025)+i*2.399,rx=W*(.19+(i%3)*.035),ry=H*(.095+(i%3)*.022);
    const x=W*.73+Math.cos(a)*rx,y=H*.25+Math.sin(a)*ry;
    ctx.save();ctx.translate(x,y);ctx.rotate(a*.4);ctx.fillStyle=i%3===0?'#efffff':'#83d8d1';ctx.globalAlpha=.34;
    ctx.beginPath();ctx.moveTo(0,-4);ctx.lineTo(3,1);ctx.lineTo(0,5);ctx.lineTo(-2,1);ctx.closePath();ctx.fill();ctx.restore();
   }
   ctx.restore();
  }else if(level===8){
   // Level 8 — heart of the belt: a luminous frozen nucleus with fractured ice rings.
   const pulse=.5+.5*Math.sin(elapsed*1.25),cx=W*.72,cy=H*.24,r=25+pulse*3;
   ctx.save();ctx.globalCompositeOperation='lighter';
   const heart=ctx.createRadialGradient(cx,cy,2,cx,cy,r*3.2);
   heart.addColorStop(0,'#eaffff66');heart.addColorStop(.28,'#8ce9df33');heart.addColorStop(1,'#8ce9df00');
   ctx.fillStyle=heart;ctx.fillRect(cx-r*3.2,cy-r*3.2,r*6.4,r*6.4);
   ctx.globalAlpha=.48+.12*pulse;ctx.strokeStyle='#d9fff8';ctx.lineWidth=2;
   for(let i=0;i<3;i++){ctx.beginPath();ctx.ellipse(cx,cy,r*(1.55+i*.42),r*(.72+i*.2),-.28,elapsed*.05+i,elapsed*.05+i+Math.PI*1.7);ctx.stroke()}
   ctx.globalAlpha=.78;ctx.fillStyle='#eaffff';ctx.shadowColor='#80E7D7';ctx.shadowBlur=22;
   ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.fill();
   ctx.shadowBlur=0;ctx.strokeStyle='#78d9d0';ctx.lineWidth=2;
   for(let i=0;i<8;i++){const a=i*Math.PI/4+elapsed*.025;ctx.beginPath();ctx.moveTo(cx+Math.cos(a)*r*.18,cy+Math.sin(a)*r*.18);ctx.lineTo(cx+Math.cos(a)*r*.9,cy+Math.sin(a)*r*.9);ctx.stroke()}
   ctx.restore();
  }
  ctx.restore();ctx.globalAlpha=1;
 }
}
function mobileCollectEffects(){return matchMedia('(pointer:coarse)').matches&&graphicsProfile().tier!=='high'}
function collectSparkle(x,y,value){
 if(!effectsOn)return;
 const milestone=({3:'COMBO ×2',5:'ОТЛИЧНО!',8:'ЗВЁЗДНЫЙ ПОТОК!',12:'КОСМИЧЕСКАЯ СЕРИЯ!'})[combo];
 const milestoneColor=combo>=12?'#ffe27a':combo>=8?'#c5a5ff':'#8fffee';
 if(mobileCollectEffects()){
  const color=value>=3?'#75eaff':'#fff3ae';
  particles.push({kind:'ring',x,y,r:7,growth:190,life:.32,max:.32,color});
  particles.push({x,y:y-7,vx:0,vy:-52,life:.65,max:.65,color,r:0,label:'+'+value});
  if(milestone)particles.push({x,y:y-27,vx:0,vy:-38,life:1,max:1,color:milestoneColor,r:0,label:milestone,labelKind:'milestone',milestoneTier:combo});
  if(combo>=8)particles.push({kind:'ring',x,y,r:combo>=12?5:12,growth:combo>=12?330:255,life:.48,max:.48,color:milestoneColor});
  if(combo>=12)particles.push({kind:'ring',x,y,r:18,growth:210,life:.55,max:.55,color:'#ffffff'});
  return;
 }
 const ringColor=value>=5?'#fff06a':value>=3?'#75eaff':'#fff3ae';
 particles.push({kind:'ring',x,y,r:5,growth:245,life:.38,max:.38,color:ringColor});
 particles.push({kind:'ring',x,y,r:12,growth:155,life:.3,max:.3,color:'#ffffff'});
 for(let i=0,n=graphicsCount(20);i<n;i++){
  const a=Math.PI*2*i/n+(Math.random()-.5)*.13,speed=85+Math.random()*145;
  particles.push({x,y,vx:Math.cos(a)*speed,vy:Math.sin(a)*speed,life:.42+Math.random()*.2,max:.62,color:i%4===0?'#ffffff':ringColor,r:1.5+Math.random()*1.8});
 }
 for(let i=0,n=graphicsCount(5);i<n;i++){
  const a=Math.PI*2*i/n+(Math.random()-.5)*.2,speed=35+Math.random()*35;
  particles.push({x,y,vx:Math.cos(a)*speed,vy:Math.sin(a)*speed,life:.28,max:.28,color:'#fff8cf',r:2.2+Math.random()*1.2});
 }
 particles.push({x,y:y-7,vx:0,vy:-52,life:.78,max:.78,color:ringColor,r:0,label:'+'+value});
 if(milestone)particles.push({x,y:y-27,vx:0,vy:-38,life:1.05,max:1.05,color:milestoneColor,r:0,label:milestone,labelKind:'milestone',milestoneTier:combo});
 if(combo>=8){
  const ringCount=graphicsCount(combo>=12?3:2);
  for(let i=0;i<ringCount;i++){
   const delay=i*.07,life=.42+i*.08;
   particles.push({kind:'ring',x,y,r:6+i*9,growth:combo>=12?300-i*28:245-i*24,life,max:life,color:i===ringCount-1?'#ffffff':milestoneColor,delay});
  }
 }
 if(combo>=12){
  for(let i=0,n=graphicsCount(10);i<n;i++){
   const a=Math.PI*2*i/n,speed=75+Math.random()*55;
   particles.push({x,y,vx:Math.cos(a)*speed,vy:Math.sin(a)*speed,life:.38,max:.38,color:i%3===0?'#ffffff':milestoneColor,r:2+Math.random()*1.5});
  }
 }
}
function updateNavigationScanner(dt){
 const tier=activeModuleTiers.scanner;if(!tier){scannerTarget=null;scannerPulseClock=0;return}
 scannerPulseClock+=dt;
 if(!scannerTarget&&scannerPulseClock>=5){
  scannerPulseClock=0;
  const radius=[0,220,280,340][Math.min(3,tier)],cx=player.x+player.w/2,cy=player.y+player.h/2;let nearest=null,best=radius*radius;
  for(const o of items){if(o.type!=='star'||o.x+o.r<0||o.x-o.r>W||o.y+o.r<0||o.y-o.r>H)continue;const d=(o.x-cx)**2+(o.y-cy)**2;if(d<=best){best=d;nearest=o}}
  if(nearest){scannerTarget=nearest;announce('ИМПУЛЬС СКАНЕРА: ЦЕЛЬ ЗАХВАЧЕНА',850);tone(520,.09,'sine',.035)}
  else scannerPulseClock=4.75;
 }
 if(scannerTarget){const tx=player.x+player.w/2,ty=player.y+player.h/2,dx=tx-scannerTarget.x,dy=ty-scannerTarget.y,distance=Math.hypot(dx,dy),step=280*dt;if(distance<=step){scannerTarget.x=tx;scannerTarget.y=ty}else if(distance>0){scannerTarget.x+=dx/distance*step;scannerTarget.y+=dy/distance*step}}
}
function drawPermanentNavigationGuide(){const tier=storeData.navGuide;if(!tier||mode!=='playing')return;const cx=player.x+player.w/2,cy=player.y+player.h/2;let target=null,bestDistance=Infinity;for(const item of items){if(item.type!=='star'||item.y+item.r<0||item.y-item.r>H)continue;const distance=(item.x-cx)**2+(item.y-cy)**2;if(distance<bestDistance){bestDistance=distance;target=item}}if(!target)return;const distance=Math.sqrt(bestDistance);const pulse=.88+.12*Math.sin(elapsed*3.4),radius=target.r+5+tier*1.5;ctx.save();ctx.globalAlpha=(.48+tier*.13)*pulse;ctx.strokeStyle=tier===3?'#d9fff6':'#83f3df';ctx.lineWidth=tier===1?1.6:tier===2?2:2.5;ctx.setLineDash(tier===1?[4,5]:tier===2?[6,4]:[]);ctx.beginPath();ctx.arc(target.x,target.y,radius,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);if(tier>=2){ctx.beginPath();ctx.moveTo(target.x-radius-4,target.y);ctx.lineTo(target.x-radius+2,target.y);ctx.moveTo(target.x+radius-2,target.y);ctx.lineTo(target.x+radius+4,target.y);ctx.moveTo(target.x,target.y-radius-4);ctx.lineTo(target.x,target.y-radius+2);ctx.moveTo(target.x,target.y+radius-2);ctx.lineTo(target.x,target.y+radius+4);ctx.stroke()}if(tier>=3){ctx.globalAlpha=.72*pulse;ctx.fillStyle='#bafff1';ctx.font='800 10px system-ui';ctx.textAlign='center';ctx.fillText('ЦЕЛЬ',target.x,target.y-radius-8)}ctx.restore()}
function drawInterfaceStabilizer(){
 const tier=storeData.stabilizer;if(!tier)return;
 const centerY=player.y+player.h/2,leftDistance=player.x,rightDistance=W-player.w-player.x;
 const nearLeft=leftDistance<=145,nearRight=rightDistance<=145,warning=tier>=2&&(nearLeft||nearRight);
 const side=leftDistance<=rightDistance?'left':'right',pulse=.72+.28*Math.sin(elapsed*7);
 ctx.save();ctx.lineCap='round';
 for(const edge of ['left','right']){
  const x=edge==='left'?13:W-13,near=edge==='left'?nearLeft:nearRight;
  ctx.globalAlpha=warning&&near?(.55+.35*pulse):.32;
  ctx.strokeStyle=warning&&near?'#ffb36b':'#75eaff';ctx.lineWidth=warning&&near?3:1.5;
  ctx.setLineDash(tier>=2?[5,8]:[3,10]);ctx.lineDashOffset=-elapsed*12;
  ctx.beginPath();ctx.moveTo(x,28);ctx.lineTo(x,H-28);ctx.stroke();ctx.setLineDash([]);
  ctx.globalAlpha=warning&&near?.95:.68;ctx.lineWidth=2.2;
  ctx.beginPath();ctx.moveTo(x-5,centerY);ctx.lineTo(x+5,centerY);ctx.stroke();
 }
 if(warning){const x=side==='left'?38:W-38;ctx.globalAlpha=.78+.2*pulse;ctx.fillStyle='#ffd09a';ctx.font='800 12px system-ui';ctx.textAlign=side==='left'?'left':'right';ctx.textBaseline='middle';ctx.shadowColor='#ff8d58';ctx.shadowBlur=10;ctx.fillText('КРАЙ ПОЛЯ',x,centerY-17)}
 ctx.restore();
}
function drawNavigationScanner(){
  const tier=activeModuleTiers.scanner;if(!tier||!scannerTarget)return;
 const nearest=scannerTarget;
 const {x,y,r}=nearest,half=r+6,corner=Math.max(6,Math.min(9,r*.55)),pulse=.94+.06*Math.sin(elapsed*3.2);
 const sx=player.x+player.w/2,sy=player.y+player.h*.48,dx=x-sx,dy=y-sy,beamPulse=.72+.28*Math.sin(elapsed*13);
 ctx.save();ctx.lineCap='round';
 ctx.globalAlpha=.2*beamPulse;ctx.strokeStyle='#45e8ff';ctx.lineWidth=9;ctx.beginPath();ctx.moveTo(sx,sy);ctx.lineTo(x,y);ctx.stroke();
 ctx.globalAlpha=.88;ctx.strokeStyle='#58f4e5';ctx.lineWidth=2.8;ctx.beginPath();ctx.moveTo(sx,sy);ctx.lineTo(x,y);ctx.stroke();
 ctx.globalAlpha=.9;ctx.strokeStyle='#f1ffff';ctx.lineWidth=1;ctx.setLineDash([8,10]);ctx.lineDashOffset=-elapsed*48;ctx.beginPath();ctx.moveTo(sx,sy);ctx.lineTo(x,y);ctx.stroke();ctx.setLineDash([]);
 for(let i=0;i<2;i++){const t=(elapsed*.72+i*.5)%1,px=sx+dx*t,py=sy+dy*t;ctx.globalAlpha=.9;ctx.fillStyle=i===0?'#ffffff':'#9ffff4';ctx.beginPath();ctx.arc(px,py,2.2,0,Math.PI*2);ctx.fill()}
 ctx.restore();
 ctx.save();ctx.globalAlpha=pulse;ctx.lineWidth=tier===1?1.8:tier===2?2.1:2.4;ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle='#83f3df';
 const x1=x-half,x2=x+half,y1=y-half,y2=y+half;
 ctx.beginPath();
 ctx.moveTo(x1+corner,y1);ctx.lineTo(x1,y1);ctx.lineTo(x1,y1+corner);
 ctx.moveTo(x2-corner,y1);ctx.lineTo(x2,y1);ctx.lineTo(x2,y1+corner);
 ctx.moveTo(x1+corner,y2);ctx.lineTo(x1,y2);ctx.lineTo(x1,y2-corner);
 ctx.moveTo(x2-corner,y2);ctx.lineTo(x2,y2);ctx.lineTo(x2,y2-corner);ctx.stroke();
 if(tier>=2){ctx.strokeStyle='#d9fff6';ctx.lineWidth=1.15;ctx.beginPath();ctx.moveTo(x,y1-4);ctx.lineTo(x,y1-1);ctx.moveTo(x,y2+1);ctx.lineTo(x,y2+4);ctx.moveTo(x1-4,y);ctx.lineTo(x1-1,y);ctx.moveTo(x2+1,y);ctx.lineTo(x2+4,y);ctx.stroke()}
 if(tier>=3){ctx.fillStyle='#83f3df';for(const side of [-1,1])for(const vert of [-1,1]){ctx.beginPath();ctx.arc(x+side*(half+5),y+vert*(half+5),1.35,0,Math.PI*2);ctx.fill()}ctx.strokeStyle='#83f3df';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x-3,y);ctx.lineTo(x+3,y);ctx.moveTo(x,y-3);ctx.lineTo(x,y+3);ctx.stroke()}
 ctx.restore();
}function drawCrystalShipExhaust(c,x,y,w,h,shape,highlight,glow,phase=0,animated=true){
 if(!['shadowGhost','starGuardian','phantom','supernova','astralTitan'].includes(shape))return;
 const guardian=shape==='starGuardian'||shape==='supernova'||shape==='astralTitan',cx=x+w/2;
 if(shape==='astralTitan'){
  c.save();c.globalCompositeOperation='lighter';c.lineCap='round';
  const pulse=animated?Math.sin(phase*18)*.035+Math.sin(phase*11+1)*.025:0;
  const titanNozzles=[{x:cx-w*.39,width:w*.034},{x:cx-w*.25,width:w*.034},{x:cx,width:w*.105,central:true},{x:cx+w*.25,width:w*.034},{x:cx+w*.39,width:w*.034}];
  for(const nozzle of titanNozzles){
   const ex=nozzle.x,base=y+h*((nozzle.central?.94:.775)+pulse),len=h*(nozzle.central?.58:.39),width=nozzle.width;
   c.shadowColor=glow;c.shadowBlur=nozzle.central?30:18;
   const outer=c.createLinearGradient(0,base,0,base+len);
   outer.addColorStop(0,'#ffffff');outer.addColorStop(.13,'#b9fbff');outer.addColorStop(.42,glow);outer.addColorStop(.78,'rgba(57,223,255,.48)');outer.addColorStop(1,'rgba(57,223,255,0)');
   c.fillStyle=outer;c.beginPath();c.moveTo(ex-width*.52,base);c.bezierCurveTo(ex-width*.78,base+len*.28,ex-width*.3,base+len*.72,ex,base+len);c.bezierCurveTo(ex+width*.3,base+len*.72,ex+width*.78,base+len*.28,ex+width*.52,base);c.closePath();c.fill();
   c.shadowBlur=10;c.fillStyle='rgba(245,255,255,.95)';c.beginPath();c.moveTo(ex-width*.2,base);c.bezierCurveTo(ex-width*.25,base+len*.25,ex-width*.12,base+len*.55,ex,base+len*.78);c.bezierCurveTo(ex+width*.12,base+len*.55,ex+width*.25,base+len*.25,ex+width*.2,base);c.closePath();c.fill();
  }
  c.restore();return;
 }
 const base=y+h*(shape==='phantom'?.62:shape==='supernova'?.64:shape==='astralTitan'?.68:.72);
 const pulse=animated?Math.sin(phase*24)*.16+Math.sin(phase*13+1)*.10:0;
 const length=h*(shape==='astralTitan'?.58:.48+pulse),width=w*(shape==='phantom'||shape==='supernova'?.055:shape==='astralTitan'?.09:.075);
 const exhaustOffset=shape==='phantom'?.27:shape==='astralTitan'?.34:.31;
 c.save();c.globalCompositeOperation='lighter';c.lineCap='round';
 for(const side of [-1,1]){
  const ex=cx+side*w*exhaustOffset;
  c.shadowColor=glow;c.shadowBlur=guardian?27:29;
  const outer=c.createLinearGradient(0,base,0,base+length);
  outer.addColorStop(0,'#ffffff');outer.addColorStop(.16,highlight);outer.addColorStop(.52,glow);outer.addColorStop(1,'rgba(255,139,74,0)');
  c.fillStyle=outer;c.beginPath();c.moveTo(ex-width*.52,base);c.quadraticCurveTo(ex-width*1.35,base+length*.48,ex,base+length);c.quadraticCurveTo(ex+width*1.35,base+length*.48,ex+width*.52,base);c.closePath();c.fill();
  c.shadowBlur=guardian?17:19;c.fillStyle=guardian?'#eaffff':'#f7edff';c.beginPath();c.moveTo(ex-width*.22,base);c.quadraticCurveTo(ex-width*.48,base+length*.36,ex,base+length*.72);c.quadraticCurveTo(ex+width*.48,base+length*.36,ex+width*.22,base);c.closePath();c.fill();
  c.globalAlpha=.78;c.strokeStyle=highlight;c.lineWidth=1.4;c.beginPath();c.moveTo(ex,base+length*.22);c.lineTo(ex,base+length*.68);c.stroke();c.globalAlpha=1;
 }
 c.restore();
}
function drawCrystalShipDetails(c,x,y,w,h,shape,highlight,glow){
 if(shape!=='shadowGhost'&&shape!=='starGuardian')return;
 const cx=x+w/2;
 c.save();c.lineJoin='round';c.lineCap='round';
 if(shape==='shadowGhost'){
  const edge='#9df0c2',bright='#e5fff0',violet='#49d18a',dark='#101b17',armor='#20382c';
  c.globalCompositeOperation='source-over';
  // Layered swept-back armor: broad outer blades, inset plates and sharp tips.
  c.shadowColor=glow;c.shadowBlur=18;
  c.fillStyle='#0c1511';c.strokeStyle=edge;c.lineWidth=1.6;
  c.beginPath();c.moveTo(cx-w*.055,y+h*.24);c.lineTo(x+w*.97,y+h*.035);c.lineTo(x+w*.78,y+h*.39);c.lineTo(x+w*.66,y+h*.48);c.lineTo(cx+w*.19,y+h*.43);c.lineTo(cx,y+h*.76);c.lineTo(cx-w*.19,y+h*.43);c.lineTo(x+w*.34,y+h*.48);c.lineTo(x+w*.22,y+h*.39);c.lineTo(x+w*.03,y+h*.035);c.closePath();c.fill();c.stroke();
  for(const side of [-1,1]){
   c.save();c.translate(cx,0);c.scale(side,1);c.translate(-cx,0);
   // Raised outer blade and secondary inner armor panel.
   c.fillStyle=armor;c.strokeStyle='#4b9b70';c.lineWidth=1.15;
   c.beginPath();c.moveTo(cx-w*.10,y+h*.29);c.lineTo(x+w*.94,y+h*.055);c.lineTo(x+w*.75,y+h*.37);c.lineTo(cx+w*.22,y+h*.48);c.lineTo(cx+w*.12,y+h*.42);c.closePath();c.fill();c.stroke();
   c.fillStyle='#17291f';c.strokeStyle='#a8f5c6';c.lineWidth=.9;
   c.beginPath();c.moveTo(x+w*.88,y+h*.10);c.lineTo(x+w*.72,y+h*.34);c.lineTo(cx+w*.25,y+h*.43);c.lineTo(cx+w*.33,y+h*.34);c.closePath();c.fill();c.stroke();
   // Violet energy rail running toward the wingtip.
   c.globalCompositeOperation='lighter';c.shadowColor=glow;c.shadowBlur=12;c.strokeStyle=violet;c.lineWidth=2.2;
   c.beginPath();c.moveTo(cx+w*.12,y+h*.34);c.lineTo(x+w*.82,y+h*.12);c.lineTo(x+w*.69,y+h*.32);c.stroke();
   c.strokeStyle=bright;c.lineWidth=.8;c.beginPath();c.moveTo(cx+w*.18,y+h*.39);c.lineTo(x+w*.66,y+h*.35);c.stroke();
   // Small illuminated wing node.
   c.fillStyle='#c8ffe0';c.beginPath();c.arc(x+w*.72,y+h*.30,2.1,0,Math.PI*2);c.fill();
   c.restore();
  }
  // Central armored spine and raised spectral cockpit.
  c.globalCompositeOperation='source-over';c.shadowBlur=20;c.shadowColor=glow;
  const spine=c.createLinearGradient(cx-w*.11,y,cx+w*.11,y+h*.75);spine.addColorStop(0,'#d9ffe8');spine.addColorStop(.28,'#477b5d');spine.addColorStop(1,dark);
  c.fillStyle=spine;c.strokeStyle=bright;c.lineWidth=1.35;
  c.beginPath();c.moveTo(cx,y-h*.035);c.lineTo(cx+w*.105,y+h*.22);c.lineTo(cx+w*.075,y+h*.57);c.lineTo(cx,y+h*.78);c.lineTo(cx-w*.075,y+h*.57);c.lineTo(cx-w*.105,y+h*.22);c.closePath();c.fill();c.stroke();
  c.fillStyle='#17291f';c.strokeStyle='#b8f5cf';c.lineWidth=1;
  c.beginPath();c.moveTo(cx,y+h*.16);c.lineTo(cx+w*.065,y+h*.34);c.lineTo(cx,y+h*.52);c.lineTo(cx-w*.065,y+h*.34);c.closePath();c.fill();c.stroke();
  c.globalCompositeOperation='lighter';c.shadowColor='#8af0b4';c.shadowBlur=18;
  c.fillStyle='#eafff1';c.beginPath();c.ellipse(cx,y+h*.34,w*.045,h*.095,0,0,Math.PI*2);c.fill();
  c.fillStyle='#49d18a';c.beginPath();c.ellipse(cx,y+h*.35,w*.022,h*.062,0,0,Math.PI*2);c.fill();
  // Twin armored engine housings with bright exhaust throats.
  for(const side of [-1,1]){
   const ex=cx+side*w*.31,ey=y+h*.49;
   c.globalCompositeOperation='source-over';c.shadowBlur=12;c.shadowColor=glow;
   c.fillStyle='#101b17';c.strokeStyle=edge;c.lineWidth=1.25;
   c.beginPath();c.moveTo(ex-side*w*.055,ey-h*.10);c.lineTo(ex+side*w*.06,ey-h*.17);c.lineTo(ex+side*w*.052,ey+h*.16);c.lineTo(ex,ey+h*.25);c.lineTo(ex-side*w*.052,ey+h*.16);c.closePath();c.fill();c.stroke();
   c.globalCompositeOperation='lighter';c.fillStyle='#d9ffe8';c.shadowBlur=15;
   c.beginPath();c.ellipse(ex,ey+h*.18,w*.027,h*.052,0,0,Math.PI*2);c.fill();
   c.strokeStyle=violet;c.lineWidth=1.3;c.beginPath();c.moveTo(ex,ey-h*.05);c.lineTo(ex,ey+h*.10);c.stroke();
  }
  // Signature split spectral crest and lower blade accents.
  c.strokeStyle=bright;c.lineWidth=1.7;c.shadowColor=glow;c.shadowBlur=13;
  c.beginPath();c.moveTo(cx-w*.105,y+h*.18);c.lineTo(cx,y-h*.015);c.lineTo(cx+w*.105,y+h*.18);c.stroke();
  c.strokeStyle=violet;c.lineWidth=2;c.beginPath();c.moveTo(cx-w*.18,y+h*.56);c.lineTo(cx-w*.08,y+h*.68);c.moveTo(cx+w*.18,y+h*.56);c.lineTo(cx+w*.08,y+h*.68);c.stroke();
  c.restore();return;
 }
 const guardian=true,edge='#9df7ff',core='#7ff4ff';
 c.globalCompositeOperation='lighter';c.shadowColor=glow;c.shadowBlur=15;
 c.fillStyle='rgba(26,151,174,.82)';c.strokeStyle=edge;c.lineWidth=1.35;
 c.beginPath();c.moveTo(cx,y+h*.18);c.lineTo(x+w*.91,y+h*.30);c.lineTo(x+w*.72,y+h*.54);c.lineTo(cx+w*.19,y+h*.43);c.lineTo(cx,y+h*.68);c.lineTo(cx-w*.19,y+h*.43);c.lineTo(x+w*.28,y+h*.54);c.lineTo(x+w*.09,y+h*.30);c.closePath();c.fill();c.stroke();
 c.lineWidth=2;c.strokeStyle='#d7ffff';c.beginPath();c.moveTo(cx,y+h*.19);c.lineTo(cx,y+h*.62);c.moveTo(x+w*.18,y+h*.27);c.lineTo(cx-w*.12,y+h*.40);c.moveTo(x+w*.82,y+h*.27);c.lineTo(cx+w*.12,y+h*.40);c.stroke();
 c.shadowBlur=20;c.fillStyle='#d9ffff';c.beginPath();c.moveTo(cx,y+h*.20);c.lineTo(cx+w*.095,y+h*.39);c.lineTo(cx,y+h*.57);c.lineTo(cx-w*.095,y+h*.39);c.closePath();c.fill();
 c.fillStyle=core;c.beginPath();c.ellipse(cx,y+h*.39,w*.055,h*.105,0,0,Math.PI*2);c.fill();
 c.shadowBlur=12;c.strokeStyle='#f4ffff';c.lineWidth=1.5;c.beginPath();c.ellipse(cx,y+h*.39,w*.085,h*.15,0,0,Math.PI*2);c.stroke();
 for(const side of [-1,1]){const ex=cx+side*w*.31,ey=y+h*.48;c.fillStyle='#167d94';c.strokeStyle=edge;c.lineWidth=1.2;c.beginPath();const wingAngle=.055;c.moveTo(ex-side*w*.045,ey-h*.035);c.lineTo(ex+side*w*.045,ey-h*(.035+wingAngle));c.lineTo(ex+side*w*.035,ey+h*.18);c.lineTo(ex,ey+h*.25);c.lineTo(ex-side*w*.035,ey+h*.18);c.closePath();c.fill();c.stroke();c.fillStyle=core;c.shadowBlur=16;c.beginPath();c.ellipse(ex,ey+h*.19,w*.025,h*.055,0,0,Math.PI*2);c.fill()}
 c.shadowBlur=18;c.strokeStyle='#b9ffff';c.lineWidth=2;c.beginPath();c.arc(cx,y+h*.34,w*.19,Math.PI*1.12,Math.PI*1.88);c.stroke();c.fillStyle='#eaffff';c.beginPath();c.arc(cx,y+h*.17,2.4,0,Math.PI*2);c.fill();
 c.restore();
}
function drawGuardianImpulseField(){
 if(abilityActive<=0||currentShip().id!=='starGuardian')return;
 const radius=shipAbilityStats('starGuardian').radius,cx=player.x+player.w/2,cy=player.y+player.h/2;
 const pulse=.5+.5*Math.sin(elapsed*8),fade=Math.min(1,abilityActive/.35);
 ctx.save();ctx.globalAlpha=(.72+.12*pulse)*fade;
 const field=ctx.createRadialGradient(cx,cy,player.w*.35,cx,cy,radius);
 field.addColorStop(0,'rgba(76,226,255,.015)');
 field.addColorStop(.72,'rgba(76,226,255,.045)');
 field.addColorStop(1,'rgba(76,226,255,.13)');
 ctx.fillStyle=field;ctx.beginPath();ctx.arc(cx,cy,radius,0,Math.PI*2);ctx.fill();
 ctx.globalAlpha=(.58+.22*pulse)*fade;ctx.strokeStyle='#62eaff';ctx.lineWidth=2.2;
 ctx.shadowColor='#62eaff';ctx.shadowBlur=graphicsProfile().glow?13:4;
 ctx.setLineDash([10,8]);ctx.lineDashOffset=-elapsed*22;
 ctx.beginPath();ctx.arc(cx,cy,radius,0,Math.PI*2);ctx.stroke();
 ctx.setLineDash([]);ctx.globalAlpha=(.22+.12*pulse)*fade;ctx.lineWidth=1;
 ctx.beginPath();ctx.arc(cx,cy,radius-6,0,Math.PI*2);ctx.stroke();
 ctx.restore();
}
function drawAstralTitanWeaponVisual(){
 if(currentShip().shape!=='astralTitan'||abilityActive<=0||!effectsOn)return;
 const cx=player.x+player.w/2,originY=player.y+player.h*.19;
 const pulse=.5+.5*Math.sin(elapsed*3.6),travel=originY-8;
 ctx.save();ctx.globalCompositeOperation='lighter';ctx.lineCap='round';ctx.lineJoin='round';
 const beam=ctx.createLinearGradient(cx,8,cx,originY);
 beam.addColorStop(0,'rgba(57,223,255,0)');
 beam.addColorStop(.38,'rgba(57,223,255,.10)');
 beam.addColorStop(.82,'rgba(80,236,255,.34)');
 beam.addColorStop(1,'rgba(255,239,190,.82)');
 ctx.strokeStyle=beam;ctx.globalAlpha=.62+.2*pulse;ctx.lineWidth=player.w*(.22+.035*pulse);
 ctx.shadowColor='#39dfff';ctx.shadowBlur=graphicsProfile().glow?22:5;
 ctx.beginPath();ctx.moveTo(cx,8);ctx.lineTo(cx,originY);ctx.stroke();
 ctx.strokeStyle='rgba(77,237,255,.9)';ctx.globalAlpha=.72;ctx.lineWidth=Math.max(1.5,player.w*.075);ctx.shadowBlur=graphicsProfile().glow?13:2;
 ctx.beginPath();ctx.moveTo(cx-player.w*.085,originY);ctx.lineTo(cx-player.w*.035,8);ctx.moveTo(cx+player.w*.085,originY);ctx.lineTo(cx+player.w*.035,8);ctx.stroke();
 ctx.strokeStyle='#f4ffff';ctx.globalAlpha=.76+.18*pulse;ctx.lineWidth=Math.max(1,player.w*.025);
 ctx.beginPath();ctx.moveTo(cx,originY);ctx.lineTo(cx,8);ctx.stroke();
 for(let i=0;i<3;i++){
  const t=(elapsed*.46+i/3)%1,py=originY-t*travel;
  ctx.globalAlpha=.45+.45*(1-t);ctx.fillStyle=i===1?'#fff5cf':'#a9fbff';ctx.shadowBlur=graphicsProfile().glow?12:3;
  ctx.beginPath();ctx.arc(cx+Math.sin(elapsed*4+i)*player.w*.025,py,1.5+2*(1-t),0,Math.PI*2);ctx.fill();
 }
 ctx.globalAlpha=.55+.35*pulse;ctx.strokeStyle='#ffe5a0';ctx.lineWidth=1.5;ctx.shadowColor='#39dfff';ctx.shadowBlur=graphicsProfile().glow?17:4;
 ctx.beginPath();ctx.ellipse(cx,originY,player.w*(.19+.025*pulse),4+2*pulse,0,0,Math.PI*2);ctx.stroke();
 ctx.restore();
}
function draw(){ctx.clearRect(0,0,W,H);drawStageAtmosphere();drawCometAtmosphere();drawGuardianImpulseField();drawAstralTitanWeaponVisual();items.forEach(o=>{ctx.save();ctx.translate(o.x,o.y);ctx.rotate(o.spin);ctx.font=o.type==='bomb'?'29px sans-serif':o.type==='crystal'?'27px sans-serif':o.type==='shield'||o.type==='heart'||o.type==='magnet'||o.type==='gold'?'27px sans-serif':'30px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.shadowBlur=graphicsProfile().glow?(o.type==='bomb'?20:o.type==='crystal'||o.type==='shield'||o.type==='heart'||o.type==='magnet'?18:10):0;ctx.shadowColor=o.type==='bomb'?'#ff4545':o.type==='shield'?'#45cfff':o.type==='heart'?'#ff5d9e':o.type==='magnet'?'#b58cff':o.type==='gold'?'#fff06a':o.type==='crystal'?'#49dfff':'#ffe27a';ctx.fillText(o.type==='bomb'?'💣':o.type==='crystal'?'💎':o.type==='shield'?'🛡️':o.type==='heart'?'❤️':o.type==='magnet'?'🧲':o.type==='gold'?'🌟':'⭐',0,0);ctx.restore()});
drawNavigationScanner();drawPermanentNavigationGuide();drawInterfaceStabilizer();
particles.forEach(q=>{ctx.globalAlpha=Math.max(0,q.life/q.max);ctx.fillStyle=q.color;if(q.kind==='ring'){ctx.save();ctx.globalCompositeOperation='lighter';ctx.strokeStyle=q.color;ctx.lineWidth=2.5*ctx.globalAlpha;ctx.shadowColor=q.color;ctx.shadowBlur=graphicsProfile().glow&&!mobileCollectEffects()?12:0;ctx.beginPath();ctx.arc(q.x,q.y,q.r,0,Math.PI*2);ctx.stroke();ctx.restore()}else if(q.label){ctx.font=q.labelKind==='milestone'?(q.milestoneTier>=12?'900 17px system-ui':q.milestoneTier>=8?'900 15px system-ui':'900 13px system-ui'):'bold 16px system-ui';ctx.textAlign='center';ctx.lineWidth=q.labelKind==='milestone'?(q.milestoneTier>=12?4:3):0;ctx.strokeStyle='#07101f';ctx.shadowColor=q.color;ctx.shadowBlur=graphicsProfile().glow&&!mobileCollectEffects()?(q.labelKind==='milestone'?16:10):0;if(q.labelKind==='milestone')ctx.strokeText(q.label,q.x,q.y);ctx.fillText(q.label,q.x,q.y);ctx.shadowBlur=0}else{ctx.save();ctx.globalCompositeOperation='lighter';ctx.shadowColor=q.color;ctx.shadowBlur=graphicsProfile().glow?7:0;ctx.beginPath();ctx.arc(q.x,q.y,q.r,0,Math.PI*2);ctx.fill();ctx.restore()}});ctx.globalAlpha=1;
if(abilityActive>0&&['shadowGhost','starGuardian','astralTitan'].includes(currentShip().id)){ctx.save();ctx.globalAlpha=currentShip().id==='astralTitan'?.28+.22*Math.sin(elapsed*15):.35+.25*Math.sin(elapsed*18);ctx.strokeStyle=currentShip().id==='shadowGhost'?'#c3a7ff':currentShip().id==='astralTitan'?'#55f2ed':'#62eaff';ctx.shadowColor=ctx.strokeStyle;ctx.shadowBlur=currentShip().id==='astralTitan'?30:22;ctx.lineWidth=currentShip().id==='astralTitan'?5:3;ctx.beginPath();ctx.ellipse(player.x+player.w/2,player.y+player.h/2,player.w*(currentShip().id==='astralTitan'?1.02:.78),player.h*(currentShip().id==='astralTitan'?.98:.72),0,0,Math.PI*2);if(currentShip().id!=='starGuardian'){ctx.fillStyle=currentShip().id==='astralTitan'?'rgba(75,239,222,.13)':'rgba(155,120,255,.16)';ctx.fill()}ctx.stroke();ctx.restore()}if(shieldReady){ctx.save();ctx.shadowBlur=24;ctx.shadowColor='#45cfff';ctx.strokeStyle='#45cfff';ctx.lineWidth=4;ctx.beginPath();ctx.roundRect(player.x-5,player.y-7,player.w+10,player.h+14,13);ctx.stroke();ctx.restore()}ctx.save();ctx.translate(player.x+player.w/2,player.y+player.h/2);ctx.rotate(shipTilt*Math.PI/180);ctx.translate(-(player.x+player.w/2),-(player.y+player.h/2));if(damageFlash>0){ctx.shadowBlur=22;ctx.shadowColor='#ff465e';ctx.strokeStyle='#ff6478';ctx.lineWidth=3;ctx.globalAlpha=.55+.45*(damageFlash/.24);ctx.strokeRect(player.x-5,player.y-5,player.w+10,player.h+10)}const shipSkin=skinDefs.find(s=>s.id===selectedSkin)||skinDefs[0];if(['shadowGhost','starGuardian','phantom','supernova','astralTitan'].includes(shipSkin.shape)){drawCrystalShipExhaust(ctx,player.x,player.y,player.w,player.h,shipSkin.shape,shipSkin.highlight,shipSkin.glow,elapsed,effectsOn)}else{const flamePulse=effectsOn?(Math.sin(elapsed*31)+Math.sin(elapsed*17+1.2))*.5:0;const flameLen=10+((flamePulse+1)*.5)*7;const flameWidth=3+((flamePulse+1)*.5)*1.8;ctx.save();ctx.translate(player.x+player.w/2,player.y+player.h+10);ctx.globalCompositeOperation='lighter';ctx.shadowBlur=16;ctx.shadowColor=shipSkin.glow;const flameGradient=ctx.createLinearGradient(0,0,0,flameLen);flameGradient.addColorStop(0,'#ffffff');flameGradient.addColorStop(.22,shipSkin.highlight);flameGradient.addColorStop(.62,shipSkin.glow);flameGradient.addColorStop(1,'#ff8b4a00');ctx.fillStyle=flameGradient;ctx.beginPath();ctx.moveTo(-flameWidth*.55,0);ctx.quadraticCurveTo(-flameWidth*1.35,flameLen*.48,0,flameLen);ctx.quadraticCurveTo(flameWidth*1.35,flameLen*.48,flameWidth*.55,0);ctx.closePath();ctx.fill();ctx.shadowBlur=7;ctx.fillStyle='#e9ffff';ctx.beginPath();ctx.moveTo(-1.5,0);ctx.quadraticCurveTo(-2.2,flameLen*.34,0,flameLen*.68);ctx.quadraticCurveTo(2.2,flameLen*.34,1.5,0);ctx.closePath();ctx.fill();ctx.restore();}if(effectsOn){ctx.save();ctx.globalCompositeOperation='lighter';ctx.shadowBlur=9;ctx.shadowColor=shipSkin.glow;for(let i=0;i<3;i++){const drift=((elapsed*42+i*13)%24),side=Math.sin(elapsed*19+i*2.1)*(1+i*.45),sparkAlpha=(1-drift/24)*(.48+i*.12);ctx.globalAlpha=sparkAlpha;ctx.fillStyle=i===1?'#ffffff':shipSkin.highlight;ctx.beginPath();ctx.arc(player.x+player.w/2+side,player.y+player.h+14+drift,Math.max(.7,1.8-drift*.045),0,Math.PI*2);ctx.fill()}ctx.restore()}ctx.shadowBlur=graphicsProfile().glow?(damageFlash>0?0:18):4;ctx.shadowColor=shipSkin.glow;ctx.fillStyle=damageFlash>0?'#ff6478':shipSkin.color;ctx.beginPath();if(shipSkin.shape==='interceptor'){ctx.moveTo(player.x+player.w/2,player.y-8);ctx.lineTo(player.x+player.w*.61,player.y+player.h*.28);ctx.lineTo(player.x+player.w+8,player.y+player.h*.12);ctx.lineTo(player.x+player.w*.82,player.y+player.h*.66);ctx.lineTo(player.x+player.w*.68,player.y+player.h*.72);ctx.lineTo(player.x+player.w*.62,player.y+player.h);ctx.lineTo(player.x+player.w/2,player.y+player.h*.82);ctx.lineTo(player.x+player.w*.38,player.y+player.h);ctx.lineTo(player.x+player.w*.32,player.y+player.h*.72);ctx.lineTo(player.x+player.w*.18,player.y+player.h*.66);ctx.lineTo(player.x-8,player.y+player.h*.12);ctx.lineTo(player.x+player.w*.39,player.y+player.h*.28)}else if(shipSkin.shape==='dart'){ctx.moveTo(player.x+player.w/2,player.y-12);ctx.lineTo(player.x+player.w*.72,player.y+player.h*.42);ctx.lineTo(player.x+player.w*.94,player.y+player.h*.72);ctx.lineTo(player.x+player.w*.59,player.y+player.h*.65);ctx.lineTo(player.x+player.w*.5,player.y+player.h+7);ctx.lineTo(player.x+player.w*.41,player.y+player.h*.65);ctx.lineTo(player.x+player.w*.06,player.y+player.h*.72);ctx.lineTo(player.x+player.w*.28,player.y+player.h*.42)}else if(shipSkin.shape==='butterfly'){ctx.moveTo(player.x+player.w/2,player.y+2);ctx.lineTo(player.x+player.w*.66,player.y+player.h*.2);ctx.lineTo(player.x+player.w+4,player.y+player.h*.08);ctx.lineTo(player.x+player.w*.87,player.y+player.h*.55);ctx.lineTo(player.x+player.w*.68,player.y+player.h*.82);ctx.lineTo(player.x+player.w*.58,player.y+player.h*.58);ctx.lineTo(player.x+player.w/2,player.y+player.h+4);ctx.lineTo(player.x+player.w*.42,player.y+player.h*.58);ctx.lineTo(player.x+player.w*.32,player.y+player.h*.82);ctx.lineTo(player.x+player.w*.13,player.y+player.h*.55);ctx.lineTo(player.x-4,player.y+player.h*.08);ctx.lineTo(player.x+player.w*.34,player.y+player.h*.2)}else if(shipSkin.shape==='phantom'){ctx.moveTo(player.x+player.w/2,player.y-13);ctx.lineTo(player.x+player.w*.58,player.y+player.h*.22);ctx.lineTo(player.x+player.w+7,player.y+player.h*.02);ctx.lineTo(player.x+player.w*.79,player.y+player.h*.48);ctx.lineTo(player.x+player.w*.69,player.y+player.h*.42);ctx.lineTo(player.x+player.w/2+4,player.y+player.h+7);ctx.lineTo(player.x+player.w/2,player.y+player.h*.62);ctx.lineTo(player.x+player.w/2-4,player.y+player.h+7);ctx.lineTo(player.x+player.w*.31,player.y+player.h*.42);ctx.lineTo(player.x+player.w*.21,player.y+player.h*.48);ctx.lineTo(player.x-7,player.y+player.h*.02);ctx.lineTo(player.x+player.w*.42,player.y+player.h*.22)}else if(shipSkin.shape==='shadowGhost'){ctx.moveTo(player.x+player.w/2,player.y-14);ctx.lineTo(player.x+player.w*.59,player.y+player.h*.2);ctx.lineTo(player.x+player.w+10,player.y+player.h*.08);ctx.lineTo(player.x+player.w*.76,player.y+player.h*.53);ctx.lineTo(player.x+player.w*.64,player.y+player.h*.44);ctx.lineTo(player.x+player.w/2,player.y+player.h+10);ctx.lineTo(player.x+player.w*.36,player.y+player.h*.44);ctx.lineTo(player.x+player.w*.24,player.y+player.h*.53);ctx.lineTo(player.x-10,player.y+player.h*.08);ctx.lineTo(player.x+player.w*.41,player.y+player.h*.2)}else if(shipSkin.shape==='astralTitan'){ctx.moveTo(player.x+player.w*.5,player.y-18);ctx.lineTo(player.x+player.w*.64,player.y+player.h*.12);ctx.lineTo(player.x+player.w*.98,player.y+player.h*.08);ctx.lineTo(player.x+player.w*.88,player.y+player.h*.29);ctx.lineTo(player.x+player.w*.99,player.y+player.h*.43);ctx.lineTo(player.x+player.w*.77,player.y+player.h*.48);ctx.lineTo(player.x+player.w*.69,player.y+player.h*.72);ctx.lineTo(player.x+player.w*.61,player.y+player.h*.68);ctx.lineTo(player.x+player.w*.5,player.y+player.h+12);ctx.lineTo(player.x+player.w*.39,player.y+player.h*.68);ctx.lineTo(player.x+player.w*.31,player.y+player.h*.72);ctx.lineTo(player.x+player.w*.23,player.y+player.h*.48);ctx.lineTo(player.x+player.w*.01,player.y+player.h*.43);ctx.lineTo(player.x+player.w*.12,player.y+player.h*.29);ctx.lineTo(player.x+player.w*.02,player.y+player.h*.08);ctx.lineTo(player.x+player.w*.36,player.y+player.h*.12)}else if(shipSkin.shape==='starGuardian'){ctx.moveTo(player.x+player.w/2,player.y-12);ctx.lineTo(player.x+player.w*.68,player.y+player.h*.28);ctx.lineTo(player.x+player.w+8,player.y+player.h*.24);ctx.lineTo(player.x+player.w*.75,player.y+player.h*.56);ctx.lineTo(player.x+player.w*.61,player.y+player.h*.54);ctx.lineTo(player.x+player.w/2,player.y+player.h+8);ctx.lineTo(player.x+player.w*.39,player.y+player.h*.54);ctx.lineTo(player.x+player.w*.25,player.y+player.h*.56);ctx.lineTo(player.x-8,player.y+player.h*.24);ctx.lineTo(player.x+player.w*.32,player.y+player.h*.28)}else if(shipSkin.shape==='supernova'){ctx.moveTo(player.x+player.w/2,player.y-12);ctx.lineTo(player.x+player.w*.58,player.y+player.h*.18);ctx.lineTo(player.x+player.w+9,player.y+player.h*.28);ctx.lineTo(player.x+player.w*.83,player.y+player.h*.52);ctx.lineTo(player.x+player.w*.72,player.y+player.h*.48);ctx.lineTo(player.x+player.w*.66,player.y+player.h*.86);ctx.lineTo(player.x+player.w/2,player.y+player.h+8);ctx.lineTo(player.x+player.w*.34,player.y+player.h*.86);ctx.lineTo(player.x+player.w*.28,player.y+player.h*.48);ctx.lineTo(player.x+player.w*.17,player.y+player.h*.52);ctx.lineTo(player.x-9,player.y+player.h*.28);ctx.lineTo(player.x+player.w*.42,player.y+player.h*.18)}else{ctx.moveTo(player.x+player.w/2,player.y-9);ctx.lineTo(player.x+player.w*.7,player.y+player.h*.38);ctx.lineTo(player.x+player.w*.62,player.y+player.h*.72);ctx.lineTo(player.x+player.w*.56,player.y+player.h*.66);ctx.lineTo(player.x+player.w/2,player.y+player.h+5);ctx.lineTo(player.x+player.w*.44,player.y+player.h*.66);ctx.lineTo(player.x+player.w*.38,player.y+player.h*.72);ctx.lineTo(player.x+player.w*.3,player.y+player.h*.38)}ctx.closePath();ctx.fill();drawPremiumShipDetails(ctx,player.x,player.y,player.w,player.h,shipSkin.shape,shipSkin.highlight,shipSkin.glow);drawCrystalShipDetails(ctx,player.x,player.y,player.w,player.h,shipSkin.shape,shipSkin.highlight,shipSkin.glow);ctx.shadowBlur=0;ctx.fillStyle=shipSkin.highlight;ctx.beginPath();ctx.ellipse(player.x+player.w/2,player.y+7,shipSkin.shape==='butterfly'?17:13,5,0,0,Math.PI*2);ctx.fill();if(!['shadowGhost','starGuardian','astralTitan'].includes(shipSkin.shape)){ctx.globalAlpha=.65;ctx.fillRect(player.x+player.w/2-7,player.y+player.h+3,14,5);ctx.globalAlpha=1;}ctx.restore()}
function setHudText(el,value){const next=String(value);if(el.textContent!==next)el.textContent=next}
function renderChronometer(){const tier=storeData.chronometer,panel=document.querySelector('#chronometerPanel'),pace=document.querySelector('#chronometerPace');if(!panel)return;const visible=tier>0&&['playing','paused','levelup','ended'].includes(mode);panel.hidden=!visible;if(!visible)return;const seconds=Math.floor(stageElapsed),minutes=Math.floor(seconds/60),remainder=seconds%60;setHudText(document.querySelector('#chronometerValue'),String(minutes).padStart(2,'0')+':'+String(remainder).padStart(2,'0'));pace.hidden=tier<2;if(tier>=2){const rate=stageElapsed>0?stageStars*60/stageElapsed:0;setHudText(pace.querySelector('b'),rate.toFixed(1).replace('.',','))}}
function scheduleFrame(){if(raf)cancelAnimationFrame(raf);return requestAnimationFrame(t=>{raf=0;loop(t)})}
function loop(t){if(mode!=='playing')return;const dt=last?Math.min((t-last)/1000,.04):0;last=t;elapsed+=dt;stageElapsed+=dt;chronometerClock+=dt;if(chronometerClock>=.25){chronometerClock=0;renderChronometer()}
const direction=Number(keys.right)-Number(keys.left);if(direction){lastMoveDirection=direction;shipTiltTarget=direction*12;}else if(pointerTiltTimer>0)pointerTiltTimer=Math.max(0,pointerTiltTimer-dt);else shipTiltTarget=0;abilityCooldown=Math.max(0,abilityCooldown-dt);abilityActive=Math.max(0,abilityActive-dt);if(currentShip().id==='astralTitan')setHudText(shieldEl,abilityActive>0?'активен · Титан':shieldReady?'готов':'нет');renderShipAbility();shipTilt+=(shipTiltTarget-shipTilt)*(1-Math.exp(-dt*12));if(Math.abs(shipTilt)<.08&&shipTiltTarget===0)shipTilt=0;player.x=Math.max(0,Math.min(W-player.w,player.x+direction*player.speed*dt));
spawn+=dt;bonusClock+=dt;const interval=Math.max(.58,.9-elapsed*.002-currentLevelConfig().spawnPressure);if(spawn>=interval){spawn=0;spawnItem()}
hitCooldown=Math.max(0,hitCooldown-dt);damageFlash=Math.max(0,damageFlash-dt);magnetTime=Math.max(0,magnetTime-dt);setHudText(magnetEl,magnetTime>0?magnetTime.toFixed(1)+' с':currentShip().magnetRadius?'пассивный':'нет');updateNavigationScanner(dt);items.forEach(o=>{if(o!==scannerTarget)o.y+=o.v*dt;o.spin+=dt*(o.type==='bomb'?1.2:o.type==='crystal'?1.8:.6);if(currentShip().id==='astralTitan'&&abilityActive>0){const beamX=player.x+player.w/2,beamTop=8,beamBottom=player.y+player.h*.19,beamHalf=player.w*.14+o.r;if(o.y>=beamTop&&o.y<=beamBottom&&Math.abs(o.x-beamX)<=beamHalf){if(o.type==='bomb'){o._titanBeamDestroyed=true}else if(['star','crystal','gold','heart','shield','magnet'].includes(o.type)){const tx=player.x+player.w/2,ty=player.y+player.h/2,dx=tx-o.x,dy=ty-o.y,dist=Math.hypot(dx,dy);if(dist>1){const step=Math.min(dist,900*dt);o.x+=dx/dist*step;o.y+=dy/dist*step}}}}if(['starGuardian','astralTitan'].includes(currentShip().id)&&abilityActive>0&&['star','crystal','gold','heart','shield','magnet'].includes(o.type)){const a=shipAbilityStats(currentShip().id),dx=player.x+player.w/2-o.x,dy=player.y+player.h/2-o.y,dist=Math.hypot(dx,dy);if(dist<=a.radius&&dist>1){const step=Math.min(dist,a.strength*dt);o.x+=dx/dist*step;o.y+=dy/dist*step}}const passiveMagnet=(currentShip().magnetRadius||0)+activeModuleTiers.collector*18,magnetRadius=magnetTime>0?230:passiveMagnet,magnetPull=magnetTime>0?380:(currentShip().magnetPull||0)+activeModuleTiers.collector*35;if(o!==scannerTarget&&magnetRadius>0&&['star','crystal','heart','gold'].includes(o.type)&&Math.abs((player.x+player.w/2)-o.x)<magnetRadius){const dx=(player.x+player.w/2)-o.x;o.x+=Math.sign(dx)*Math.min(Math.abs(dx),magnetPull*dt)}});
items=items.filter(o=>{if(o._titanBeamDestroyed){announce('ЛУЧ ТИТАНА: БОМБА УНИЧТОЖЕНА!',900);playBombImpactSound(false);burst(o.x,o.y,'#39dfff',30);impactEffect(o.x,o.y,'#39dfff',1.45);return false}if(mode!=='playing')return mode==='levelup';if(o.y+o.r>=player.y&&o.y-o.r<=player.y+player.h&&o.x>=player.x-4&&o.x<=player.x+player.w+4){if(o.type==='bomb'){if(currentShip().id==='shadowGhost'&&abilityActive>0){burst(player.x+player.w/2,player.y+player.h/2,'#39d98a',12)}else if((currentShip().id==='astralTitan'&&abilityActive>0)||shieldReady||(selectedSkin==='gold'&&phoenixShield)){runStats.shieldBlocks++;if(shieldReady&&!(currentShip().id==='astralTitan'&&abilityActive>0)){shieldReady=false;storeShieldActive=false}else if(selectedSkin==='gold'&&phoenixShield)phoenixShield=false;shieldEl.textContent=selectedSkin==='gold'&&phoenixShield?'готов · Феникс':'нет';announce('ЩИТ СПАС! БОМБА ПОГЛОЩЕНА!',1200);playBombImpactSound(true);burst(o.x,o.y,'#45cfff',20);impactEffect(o.x,o.y,'#45cfff',1.2);shieldPulse()}else{runStats.bombsHit++;loseLife('БОМБА! -1 ЖИЗНЬ!',true);burst(o.x,o.y,'#ff7b45',22);impactEffect(o.x,o.y,'#ff7048',1.35)}}else if(o.type==='shield'){runStats.shields++;shieldReady=true;shieldEl.textContent='готов';announce('ЩИТ АКТИВИРОВАН!');tone(780,.16,'sine',.065);burst(o.x,o.y,'#45cfff',16);shieldPulse()}else if(o.type==='heart'){runStats.hearts++;collectHeart(o.x,o.y)}else if(o.type==='gold'){runStats.gold++;awardCredits(5);achievementData.gold++;saveAchievementData();if(achievementData.gold>=5)unlockAchievement('gold');addScore(5,o.x,o.y);countStageStar();announce('ЗОЛОТАЯ ЗВЕЗДА! +5',1100);burst(o.x,o.y,'#fff06a',24)}else if(o.type==='magnet'){runStats.magnets++;magnetTime=6;magnetEl.textContent='6.0 с';announce('МАГНИТ АКТИВИРОВАН!');tone(720,.18,'triangle',.065);burst(o.x,o.y,'#b58cff',18)}else{if(o.type==='crystal'){runStats.crystals++;achievementData.crystals++;saveAchievementData();awardCrystal();if(achievementData.crystals>=10)unlockAchievement('crystals');awardCredits(3);addScore(3,o.x,o.y)}else{runStats.stars++;unlockAchievement('first');awardCredits(1);addScore(1,o.x,o.y);countStageStar()}}return false}if(o.y>=H+28){if(o.type==='bomb')runStats.bombsAvoided++;if(o.type==='star'||o.type==='crystal'){runStats.missed++;combo=0;comboEl.textContent='—';if(o.type==='star')loseLife()}return false}return true});if(scannerTarget&&!items.includes(scannerTarget))scannerTarget=null;if(mode!=='playing'){draw();return}
let particleWrite=0;for(let i=0;i<particles.length;i++){const q=particles[i];if(q.kind==='ring'){q.r+=q.growth*dt}else{q.x+=q.vx*dt;q.y+=q.vy*dt;q.vx*=Math.pow(.08,dt);q.vy*=Math.pow(.08,dt)}q.life-=dt;if(q.life>0)particles[particleWrite++]=q}particles.length=particleWrite;
timeLeft=Math.max(0,timeLeft-dt);setHudText(timeEl,Math.ceil(timeLeft));draw();if(timeLeft<=0){end('time');return}raf=scheduleFrame()}
function setKey(k,v){if(k==='ArrowLeft'||k==='a'||k==='A')keys.left=v;if(k==='ArrowRight'||k==='d'||k==='D')keys.right=v}
addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight',' '].includes(e.key))e.preventDefault();setKey(e.key,true);if(e.code==='KeyE'||e.key==='e'||e.key==='E'){e.preventDefault();if(!e.repeat)activateShipAbility();}if(e.key==='Escape')pause()});
addEventListener('keyup',e=>setKey(e.key,false));
addEventListener('blur',()=>{keys.left=keys.right=false;if(mode==='playing')pause()});
startBtn.addEventListener('click',()=>mode==='paused'?pause():mode==='levelup'?continueLevel():start());
document.querySelector('#pause').addEventListener('click',pause);document.querySelector('#restart').addEventListener('click',start);
function hold(id,k){const b=document.querySelector(id);b.addEventListener('pointerdown',e=>{e.preventDefault();keys[k]=true;b.setPointerCapture(e.pointerId)});['pointerup','pointercancel','lostpointercapture'].forEach(ev=>b.addEventListener(ev,()=>keys[k]=false))}
hold('#left','left');hold('#right','right');
function movePlayerToPointer(e){if(mode!=='playing')return;const rect=canvas.getBoundingClientRect();if(!rect.width)return;const logicalX=(e.clientX-rect.left)*(W/rect.width);if(lastPointerX!==null){const pointerDelta=logicalX-lastPointerX;if(Math.abs(pointerDelta)>1.5){lastMoveDirection=Math.sign(pointerDelta);shipTiltTarget=Math.sign(pointerDelta)*12;pointerTiltTimer=.16}}lastPointerX=logicalX;player.x=Math.max(0,Math.min(W-player.w,logicalX-player.w/2))}
let steeringTouchId=null;
const isGameplayControl=e=>e.target instanceof Element&&e.target.closest('button,a,input,select,textarea,#overlay');
document.addEventListener('pointerdown',e=>{
 if(e.pointerType!=='touch'||mode!=='playing'||steeringTouchId!==null||isGameplayControl(e))return;
 steeringTouchId=e.pointerId;lastPointerX=null;
 if(e.cancelable)e.preventDefault();
 try{canvas.setPointerCapture(e.pointerId)}catch{}
 movePlayerToPointer(e);
},{passive:false});
document.addEventListener('pointermove',e=>{
 if(e.pointerType==='touch'){
  if(e.pointerId!==steeringTouchId)return;
  if(mode==='playing'){if(e.cancelable)e.preventDefault();movePlayerToPointer(e)}
 }else if((e.pointerType==='mouse'||e.pointerType==='pen')&&e.target===canvas)movePlayerToPointer(e);
},{passive:false});
function releaseSteeringTouch(e){if(e.pointerId!==steeringTouchId)return;steeringTouchId=null;lastPointerX=null}
document.addEventListener('pointerup',releaseSteeringTouch);
document.addEventListener('pointercancel',releaseSteeringTouch);
canvas.addEventListener('lostpointercapture',releaseSteeringTouch);
canvas.addEventListener('pointerdown',e=>{if(e.pointerType==='pen'||e.pointerType==='mouse')movePlayerToPointer(e)});
function syncSoundButtons(){['#sound','#settingsSound'].forEach(selector=>{const button=document.querySelector(selector);if(button){button.textContent='Звук: '+(soundOn?'вкл.':'выкл.');button.setAttribute('aria-pressed',String(soundOn))}})}
function toggleSound(){soundOn=!soundOn;syncSoundButtons();if(soundOn){audioReady();tone(660);if(mode==='intro')startIntroEngine()}else stopIntroEngine()}
document.querySelector('#sound').addEventListener('click',toggleSound);document.querySelector('#settingsSound').addEventListener('click',toggleSound);syncSoundButtons();
function syncEffectsButtons(){['#motion','#settingsEffects'].forEach(selector=>{const button=document.querySelector(selector);if(button){button.textContent='Эффекты: '+(effectsOn?'вкл.':'выкл.');button.setAttribute('aria-pressed',String(effectsOn))}})}
function toggleEffects(){effectsOn=!effectsOn;syncEffectsButtons();if(!effectsOn)particles=[]}
document.querySelector('#motion').addEventListener('click',toggleEffects);document.querySelector('#settingsEffects').addEventListener('click',toggleEffects);syncEffectsButtons();
const skinDefs=[
{id:'mint',name:'Стрела — разведчик',desc:'Сбалансированный корабль для точного пилотирования.',shape:'scout',price:0,color:'#16b8a6',highlight:'#b8fff2',glow:'#16b8a6',speed:1,lives:3,damageTaken:2,magnetRadius:0,magnetPull:0,ability:'Универсальный класс без слабых сторон.'},
{id:'gold',name:'Феникс — перехватчик',desc:'Боевой перехватчик с одноразовым щитом на каждом уровне.',shape:'interceptor',price:30,color:'#e6a92e',highlight:'#fff0a0',glow:'#ffc94a',speed:1.04,lives:3,damageTaken:2,magnetRadius:0,magnetPull:0,ability:'Автоматически блокирует одну бомбу на каждом уровне.'},
{id:'nebula',name:'Небула — звёздный клинок',desc:'Лёгкий скоростной клинок для охоты за добычей.',shape:'dart',price:60,color:'#8b62e8',highlight:'#e1caff',glow:'#a77bff',speed:1.16,lives:3,damageTaken:2,magnetRadius:0,magnetPull:0,ability:'На 16% быстрее остальных кораблей.'},
{id:'pulse',name:'Луна — крылатый лайнер',desc:'Крылатый лайнер с полем притяжения звёзд.',shape:'butterfly',price:90,color:'#e65c9b',highlight:'#ffd0e8',glow:'#ff75bd',speed:1,lives:3,damageTaken:2,magnetRadius:150,magnetPull:270,ability:'Пассивно притягивает звёзды, кристаллы и бонусы.'}
,{id:'phantom',name:'\u0424\u0430\u043d\u0442\u043e\u043c',desc:'\u0411\u043e\u0435\u0432\u043e\u0439 \u043a\u043e\u0440\u043f\u0443\u0441, \u0442\u0435\u043d\u0435\u0432\u044b\u0435 \u043f\u043b\u0430\u0441\u0442\u0438\u043d\u044b, \u0444\u0438\u043e\u043b\u0435\u0442\u043e\u0432\u043e\u0435 \u044f\u0434\u0440\u043e. +1 \u0436\u0438\u0437\u043d\u044c.',shape:'phantom',price:150,color:'#5140a8',highlight:'#d6c5ff',glow:'#9b78ff',speed:.88,lives:4,damageTaken:2,magnetRadius:0,magnetPull:0,ability:'Четыре сердца вместо трёх.'},
{id:'supernova',name:'\u0421\u0432\u0435\u0440\u0445\u043d\u043e\u0432\u0430',desc:'\u0424\u043b\u0430\u0433\u043c\u0430\u043d\u0441\u043a\u0438\u0439 \u043a\u0440\u0435\u0439\u0441\u0435\u0440: \u043c\u043d\u043e\u0433\u043e\u0441\u043b\u043e\u0439\u043d\u0430\u044f \u0431\u0440\u043e\u043d\u044f, \u0431\u0438\u0440\u044e\u0437\u043e\u0432\u043e\u0435 \u044f\u0434\u0440\u043e. +1 \u0436\u0438\u0437\u043d\u044c.',shape:'supernova',price:220,color:'#b88936',highlight:'#d8fff2',glow:'#ffd36a',speed:.94,lives:4,damageTaken:1,magnetRadius:0,magnetPull:0,ability:'Получает только половину сердца урона при попадании.'},
{id:'shadowGhost',name:'Теневой призрак',desc:'Манёвренный истребитель, переходящий в фазовое состояние для защиты от опасностей.',shape:'shadowGhost',price:75,currency:'crystal',color:'#20382c',highlight:'#c8ffe0',glow:'#39d98a',speed:1.08,lives:4,damageTaken:1,magnetRadius:0,magnetPull:0,ability:'Фантомная оболочка: 2 секунды полной неуязвимости от бомб и столкновений. Улучшается до 3,5 секунды.'},
{id:'starGuardian',name:'Звёздный страж',desc:'Энергетический сборщик с импульсом притяжения обычных звёзд.',shape:'starGuardian',price:100,currency:'crystal',color:'#147e9a',highlight:'#b9f8ff',glow:'#4ddfff',speed:1,lives:4,damageTaken:1,magnetRadius:0,magnetPull:0,ability:'Импульс: притягивает только обычные звёзды в радиусе 180.'},
{id:'astralTitan',name:'Астральный Титан',desc:'Премиальный флагман. Пять сердец, усиленная броня, мощный луч и способность «Звёздный апокалипсис». Параметры способности и брони будут настроены отдельно.',shape:'astralTitan',price:0,currency:'premium',premium:true,color:'#202a38',highlight:'#ffe3a0',glow:'#39dfff',speed:1,lives:5,damageTaken:1,magnetRadius:0,magnetPull:0,ability:'Звёздный апокалипсис: энергетическая волна уничтожает опасности и притягивает обычные звёзды.'}
];
const TEMPORARY_TITAN_TEST_UNLOCK=true; // Session-only test access; does not grant permanent ownership.
 const titanTestButton=document.querySelector('#premiumTitanTestSelect');if(titanTestButton){titanTestButton.disabled=!TEMPORARY_TITAN_TEST_UNLOCK;titanTestButton.setAttribute('aria-disabled',String(!TEMPORARY_TITAN_TEST_UNLOCK));titanTestButton.textContent=TEMPORARY_TITAN_TEST_UNLOCK?'Выбрать · ТЕСТ':'Скоро · покупка за реальные деньги';}
let credits=0,crystalBalance=0,ownedSkins=['mint'],selectedSkin='mint';
let shipUpgrades={shadowGhost:0,starGuardian:0};try{const savedUpgrades=JSON.parse(localStorage.getItem('star-catcher-ship-upgrades-v1')||'null');if(savedUpgrades)for(const id of Object.keys(shipUpgrades))shipUpgrades[id]=Math.max(0,Math.min(3,Math.floor(Number(savedUpgrades[id])||0)))}catch{}
function saveShipUpgrades(){try{localStorage.setItem('star-catcher-ship-upgrades-v1',JSON.stringify(shipUpgrades))}catch{}}
function shipAbilityStats(id){const tier=shipUpgrades[id]||0;if(id==='astralTitan')return{cooldown:12,duration:4,radius:230,strength:300};return id==='shadowGhost'?{cooldown:[12,11,10,9][tier],duration:[2,2.5,3,3.5][tier]}:{cooldown:[12,11,10,9][tier],duration:tier>=3?3.5:tier>=2?3:2.5,radius:tier>=3?230:tier>=1?200:180,strength:240};}
function saveCrystalBalance(){try{localStorage.setItem('star-catcher-crystals-v1',String(crystalBalance))}catch{}}
function awardCrystal(){crystalBalance++;saveCrystalBalance();updateWalletUI()}
try{const migrated=localStorage.getItem('star-catcher-crystals-migrated-v1');if(!migrated){const existing=localStorage.getItem('star-catcher-crystals-v1');if(existing===null){crystalBalance=Math.max(0,Math.floor(Number(achievementData.crystals)||0));saveCrystalBalance()}else crystalBalance=Math.max(0,Math.floor(Number(existing)||0));localStorage.setItem('star-catcher-crystals-migrated-v1','1')}else crystalBalance=Math.max(0,Math.floor(Number(localStorage.getItem('star-catcher-crystals-v1'))||0))}catch{}
let storeData={shield:0,magnet:0,engine:0,collector:0,scanner:0,stabilizer:0,chronometer:0,navGuide:0};try{const savedStore=JSON.parse(localStorage.getItem('star-catcher-store-v1')||'null');if(savedStore)storeData={shield:Math.max(0,Math.min(30,Number(savedStore.shield)||0)),magnet:Math.max(0,Math.min(30,Number(savedStore.magnet)||0)),engine:Math.max(0,Math.min(3,Number(savedStore.engine)||0)),collector:Math.max(0,Math.min(3,Number(savedStore.collector)||0)),scanner:Math.max(0,Math.min(3,Math.floor(Number(savedStore.scanner)||0))),stabilizer:Math.max(0,Math.min(2,Math.floor(Number(savedStore.stabilizer)||0))),chronometer:Math.max(0,Math.min(2,Math.floor(Number(savedStore.chronometer)||0))),navGuide:Math.max(0,Math.min(3,Math.floor(Number(savedStore.navGuide)||0)))}}catch{}
let storeRuns={engine:0,collector:0,scanner:0};let activeModuleTiers={engine:0,collector:0,scanner:0};try{const savedRuns=JSON.parse(localStorage.getItem('star-catcher-store-runs-v1')||'null');if(savedRuns){for(const id of Object.keys(storeRuns))storeRuns[id]=Math.max(0,Math.min(30,Math.floor(Number(savedRuns[id])||0)))}else{for(const id of Object.keys(storeRuns))if(storeData[id]>0)storeRuns[id]=10}}catch{}
try{credits=Math.max(0,Number(localStorage.getItem('star-catcher-credits-v1'))||0);const shopSave=JSON.parse(localStorage.getItem('star-catcher-shop-v1')||'null');if(shopSave&&Array.isArray(shopSave.owned)){ownedSkins=[...new Set(['mint',...shopSave.owned.filter(id=>skinDefs.some(s=>s.id===id))])];selectedSkin=ownedSkins.includes(shopSave.selected)?shopSave.selected:'mint'}}catch{}
const menuScreen=document.querySelector('#menuScreen'),shopScreen=document.querySelector('#shopScreen'),shipMarketScreen=document.querySelector('#shipMarketScreen'),storeScreen=document.querySelector('#storeScreen'),galaxyScreen=document.querySelector('#galaxyScreen'),recordsScreen=document.querySelector('#recordsScreen'),settingsScreen=document.querySelector('#settingsScreen'),gamePanel=document.querySelector('#gamePanel'),shopGrid=document.querySelector('#shopGrid'),shipMarketGrid=document.querySelector('#shipMarketGrid');
let shopSaveTimer;function flushShopSave(){clearTimeout(shopSaveTimer);try{localStorage.setItem('star-catcher-credits-v1',String(credits));localStorage.setItem('star-catcher-shop-v1',JSON.stringify({owned:ownedSkins,selected:selectedSkin}));saveCrystalBalance();saveShipUpgrades()}catch{}}function queueShopSave(){clearTimeout(shopSaveTimer);shopSaveTimer=setTimeout(flushShopSave,500)}function saveShop(){flushShopSave()}
function saveStoreData(){try{localStorage.setItem('star-catcher-store-v1',JSON.stringify(storeData));localStorage.setItem('star-catcher-store-runs-v1',JSON.stringify(storeRuns))}catch{}}
function activateStageEquipment(){activeModuleTiers={engine:storeRuns.engine>0?storeData.engine:0,collector:storeRuns.collector>0?storeData.collector:0,scanner:storeRuns.scanner>0?storeData.scanner:0};for(const id of Object.keys(activeModuleTiers)){if(storeRuns[id]>0){storeRuns[id]--;if(storeRuns[id]===0)storeData[id]=0}}shieldReady=storeData.shield>0;storeShieldActive=shieldReady;if(shieldReady)storeData.shield--;magnetTime=storeData.magnet>0?10:0;if(magnetTime>0)storeData.magnet--;saveStoreData();player.speed=620*(currentShip().speed||1)*(1+activeModuleTiers.engine*.05);shieldEl.textContent=shieldReady?'готов':selectedSkin==='gold'?'готов · Феникс':'нет';magnetEl.textContent=magnetTime>0?'10.0 с':currentShip().magnetRadius?'пассивный':'нет';renderStore()}
const temporaryUpgradePrices={engine:{5:[35,65,95],10:[60,110,160]},collector:{5:[30,55,80],10:[50,85,120]},scanner:{5:[55,80,110],10:[90,130,180]}};
function storeItemLimit(id){return ['engine','collector','scanner'].includes(id)?3:30}
function storeItemCost(id,runs){const tier=Math.min(3,storeData[id]+1);return temporaryUpgradePrices[id]?.[runs]?.[tier-1]??Infinity}
function setStorePrice(button,label,price){button.textContent=label;if(!Number.isFinite(price))return;button.append(' · ');const group=document.createElement('span');group.className='store-price';const amount=document.createElement('span');amount.textContent=String(price);const icon=document.createElement('span');icon.className='coin-icon';icon.setAttribute('aria-hidden','true');icon.textContent='✦';group.append(amount,icon);button.append(group)}
function renderStore(){setHudText(document.querySelector('#storeWallet'),credits);const chronometerLevel=storeData.chronometer;setHudText(document.querySelector('#storeChronometerLevel'),'Уровень: '+chronometerLevel+' / 2 · '+(chronometerLevel?'Постоянно активен':'Не активирован'));const chronometerButton=document.querySelector('[data-store-item="chronometer"]');if(chronometerButton){const nextPrice=[90,150][chronometerLevel];setStorePrice(chronometerButton,chronometerLevel>=2?'Максимальный уровень':'Уровень '+(chronometerLevel+1),chronometerLevel>=2?Infinity:nextPrice);chronometerButton.disabled=chronometerLevel>=2||credits<nextPrice}const navGuideLevel=storeData.navGuide;setHudText(document.querySelector('#storeNavGuideLevel'),'Уровень: '+navGuideLevel+' / 3 · '+(navGuideLevel?'Постоянно активен':'Не активирован'));const navGuideButton=document.querySelector('[data-store-item="navGuide"]');if(navGuideButton){const navGuidePrices=[120,180,260];setStorePrice(navGuideButton,navGuideLevel>=3?'Максимальный уровень':'Уровень '+(navGuideLevel+1),navGuideLevel>=3?Infinity:navGuidePrices[navGuideLevel]);navGuideButton.disabled=navGuideLevel>=3||credits<navGuidePrices[navGuideLevel]}const stabilizerLevel=storeData.stabilizer;setHudText(document.querySelector('#storeStabilizerLevel'),'Уровень: '+stabilizerLevel+' / 2 · '+(stabilizerLevel?'Постоянно активен':'Не активирован'));const stabilizerButton=document.querySelector('[data-store-item="stabilizer"]');if(stabilizerButton){const nextPrice=[100,160][stabilizerLevel];setStorePrice(stabilizerButton,stabilizerLevel>=2?'Максимальный уровень':'Уровень '+(stabilizerLevel+1),stabilizerLevel>=2?Infinity:nextPrice);stabilizerButton.disabled=stabilizerLevel>=2||credits<nextPrice}setHudText(document.querySelector('#storeShieldOwned'),'Уровней в запасе: '+storeData.shield);setHudText(document.querySelector('#storeMagnetOwned'),'Уровней в запасе: '+storeData.magnet);for(const id of ['engine','collector','scanner']){const label=id==='engine'?'storeEngineLevel':id==='collector'?'storeCollectorLevel':'storeScannerLevel';setHudText(document.querySelector('#'+label),'Уровень: '+storeData[id]+' / 3 · '+(storeRuns[id]>0?'Осталось уровней: '+storeRuns[id]:'Не активировано'))}document.querySelectorAll('[data-store-item][data-store-runs]').forEach(button=>{const id=button.dataset.storeItem,runs=Number(button.dataset.storeRuns),price=storeItemCost(id,runs),tier=Math.min(3,storeData[id]+1);setStorePrice(button,(storeData[id]>=3?'Продлить':'Уровень '+tier)+' · '+runs+' уровней',price);button.disabled=!Number.isFinite(price)||credits<price});document.querySelectorAll('[data-store-item][data-store-pack]').forEach(button=>{const id=button.dataset.storeItem,pack=Number(button.dataset.storePack),unit=id==='shield'?25:id==='magnet'?20:Infinity,price=unit*pack;setStorePrice(button,storeData[id]+pack>storeItemLimit(id)?'Недостаточно места':pack+' уровней',storeData[id]+pack>storeItemLimit(id)?Infinity:price);button.disabled=storeData[id]+pack>storeItemLimit(id)||credits<price})}
function buyStoreItem(id,runs,pack){if(!Object.hasOwn(storeData,id))return;const temporary=['engine','collector','scanner'].includes(id);let price;if(id==='navGuide'){const level=storeData.navGuide,prices=[120,180,260];if(level>=3)return;price=prices[level];if(credits<price)return;credits-=price;storeData.navGuide=level+1}else if(id==='stabilizer'||id==='chronometer'){const level=storeData[id];if(level>=2)return;price=id==='stabilizer'?[100,160][level]:[90,150][level];if(credits<price)return;credits-=price;storeData[id]=level+1}else if(temporary){if(![5,10].includes(runs)||storeData[id]>=3&&storeRuns[id]<=0)return;price=storeItemCost(id,runs);if(!Number.isFinite(price)||credits<price)return;credits-=price;storeData[id]=Math.min(3,storeData[id]+1);storeRuns[id]=Math.min(30,storeRuns[id]+runs)}else if(['shield','magnet'].includes(id)){if(![5,10].includes(pack))return;price=(id==='shield'?25:20)*pack;if(storeData[id]+pack>storeItemLimit(id)||credits<price)return;credits-=price;storeData[id]+=pack}else return;saveShop();saveStoreData();updateWalletUI();announce(temporary?'Улучшение куплено!':(['stabilizer','chronometer','navGuide'].includes(id)?'Постоянное улучшение активировано!':'Запас снаряжения пополнен на '+pack+' уровней.'),1400)}function updateWalletUI(){setHudText(document.querySelector('#walletCount'),credits);setHudText(document.querySelector('#shopWallet'),credits);setHudText(document.querySelector('#marketWallet'),credits);setHudText(document.querySelector('#storeWallet'),credits);setHudText(document.querySelector('#crystalWalletCount'),crystalBalance);setHudText(document.querySelector('#shopCrystalWallet'),crystalBalance);setHudText(document.querySelector('#marketCrystalWallet'),crystalBalance);const walletLabel=document.querySelector('.menu-wallet div:first-child small');if(walletLabel)setHudText(walletLabel,'Кредиты');setHudText(document.querySelector('#menuBest'),best);setHudText(document.querySelector('#menuAchievements'),achievementData.unlocked.length+'/6');renderStore()}
function awardCredits(amount){credits+=amount;queueShopSave();if(mode==='playing'){setHudText(document.querySelector('#walletCount'),credits);setHudText(document.querySelector('#shopWallet'),credits)}else updateWalletUI()}
function drawAstralTitanArchitecture(g,x,y,w,h,highlight,glow){
 const cx=x+w/2;
 g.save();g.lineJoin='round';g.lineCap='round';
 // Broad layered command wings: heavy graphite armor with platinum-gold edges.
 for(const side of [-1,1]){
  g.save();g.translate(cx,0);g.scale(side,1);g.translate(-cx,0);
  g.shadowColor=glow;g.shadowBlur=14;
  g.beginPath();g.moveTo(cx+w*.075,y+h*.27);g.lineTo(x+w*.93,y+h*.08);g.lineTo(x+w*.82,y+h*.31);g.lineTo(x+w*.68,y+h*.48);g.lineTo(cx+w*.16,y+h*.55);g.lineTo(cx+w*.12,y+h*.43);g.closePath();
  g.fillStyle='#111e2a';g.fill();g.strokeStyle=highlight;g.lineWidth=1.8;g.stroke();
  g.beginPath();g.moveTo(cx+w*.16,y+h*.34);g.lineTo(x+w*.78,y+h*.17);g.lineTo(x+w*.68,y+h*.35);g.lineTo(cx+w*.2,y+h*.48);g.closePath();
  g.fillStyle='#35404a';g.fill();g.strokeStyle='#ffe9b5';g.lineWidth=.8;g.stroke();
  g.beginPath();g.moveTo(x+w*.28,y+h*.23);g.lineTo(x+w*.54,y+h*.34);g.lineTo(cx+w*.18,y+h*.4);g.stroke();
  // Hinged outer armor panel: gently opens and closes without changing the ship hitbox.
  const panelSwing=.10+Math.sin(elapsed*1.45)*.045;
  g.save();g.translate(cx+w*.285,y+h*.34);g.rotate(-panelSwing);
  g.shadowColor=glow;g.shadowBlur=12;
  g.beginPath();g.moveTo(0,-h*.115);g.lineTo(w*.205,-h*.19);g.lineTo(w*.245,-h*.035);g.lineTo(w*.19,h*.13);g.lineTo(0,h*.095);g.closePath();
  g.fillStyle='#172632';g.fill();g.strokeStyle=highlight;g.lineWidth=1.5;g.stroke();
  g.beginPath();g.moveTo(w*.025,-h*.075);g.lineTo(w*.175,-h*.125);g.lineTo(w*.205,-h*.025);g.lineTo(w*.035,h*.055);g.closePath();
  g.fillStyle='#46515a';g.fill();g.strokeStyle='#fff0c8';g.lineWidth=.8;g.stroke();
  g.strokeStyle='#72efff';g.lineWidth=1.1;g.globalAlpha=.78;
  g.beginPath();g.moveTo(w*.045,-h*.005);g.lineTo(w*.17,-h*.045);g.stroke();
  g.restore();
  // Horizontal armored turbine pod, mirrored to keep both wings perfectly symmetrical.
  g.save();g.translate(x+w*.805,y+h*.545);
  g.shadowColor=glow;g.shadowBlur=9;
  g.fillStyle='#0a1722';g.strokeStyle=highlight;g.lineWidth=1.35;
  g.beginPath();g.moveTo(-w*.067,-h*.025);g.lineTo(-w*.052,-h*.052);g.lineTo(w*.052,-h*.052);g.lineTo(w*.067,-h*.025);g.lineTo(w*.067,h*.025);g.lineTo(w*.052,h*.052);g.lineTo(-w*.052,h*.052);g.lineTo(-w*.067,h*.025);g.closePath();
  g.fill();g.stroke();
  g.fillStyle='#35404a';g.beginPath();g.moveTo(-w*.049,-h*.027);g.lineTo(w*.049,-h*.027);g.lineTo(w*.057,-h*.012);g.lineTo(w*.057,h*.012);g.lineTo(w*.049,h*.027);g.lineTo(-w*.049,h*.027);g.lineTo(-w*.057,h*.012);g.lineTo(-w*.057,-h*.012);g.closePath();g.fill();
  g.strokeStyle='rgba(255,233,181,.9)';g.lineWidth=.85;g.beginPath();g.moveTo(-w*.045,0);g.lineTo(w*.045,0);g.stroke();
  g.fillStyle='#39dfff';g.shadowBlur=10;g.fillRect(-w*.018,-h*.018,w*.036,h*.036);
  g.restore();g.restore();
 }
 // Broad command capsule with raised, overlapping gold armor plates.
 g.shadowColor=glow;g.shadowBlur=22;
 g.beginPath();g.moveTo(cx,y-10);g.lineTo(cx+w*.195,y+h*.2);g.lineTo(cx+w*.135,y+h*.72);g.lineTo(cx,y+h+5);g.lineTo(cx-w*.135,y+h*.72);g.lineTo(cx-w*.195,y+h*.2);g.closePath();
 const metal=g.createLinearGradient(cx-w*.195,0,cx+w*.195,0);metal.addColorStop(0,'#62451f');metal.addColorStop(.18,'#d7a64e');metal.addColorStop(.34,'#ffe9ae');metal.addColorStop(.5,'#3b454d');metal.addColorStop(.66,'#ffe9ae');metal.addColorStop(.82,'#d7a64e');metal.addColorStop(1,'#62451f');g.fillStyle=metal;g.fill();g.strokeStyle='#fff0c8';g.lineWidth=2;g.stroke();
 // Raised shoulder plates add visible thickness without altering the collision shape.
 for(const side of [-1,1]){
  g.save();g.translate(cx,0);g.scale(side,1);g.translate(-cx,0);
  g.shadowColor='#ffcf70';g.shadowBlur=8;
  g.beginPath();g.moveTo(cx+w*.12,y+h*.22);g.lineTo(cx+w*.185,y+h*.29);g.lineTo(cx+w*.15,y+h*.57);g.lineTo(cx+w*.095,y+h*.68);g.lineTo(cx+w*.08,y+h*.48);g.closePath();
  const plate=g.createLinearGradient(cx+w*.08,0,cx+w*.185,0);plate.addColorStop(0,'#6f4a20');plate.addColorStop(.48,'#ffd77f');plate.addColorStop(1,'#8a602b');g.fillStyle=plate;g.fill();g.strokeStyle='#fff0c8';g.lineWidth=1.15;g.stroke();
  g.strokeStyle='rgba(255,244,207,.9)';g.lineWidth=.9;g.beginPath();g.moveTo(cx+w*.13,y+h*.3);g.lineTo(cx+w*.12,y+h*.53);g.stroke();
  g.restore();
 }
 g.fillStyle='#39dfff';g.shadowColor='#39dfff';g.shadowBlur=24;g.beginPath();g.ellipse(cx,y+h*.36,w*.105,h*.15,0,0,Math.PI*2);g.fill();
 g.fillStyle='#eaffff';g.shadowBlur=10;g.beginPath();g.ellipse(cx,y+h*.35,w*.043,h*.085,0,0,Math.PI*2);g.fill();
 g.strokeStyle='#ffe3a0';g.lineWidth=1.6;g.beginPath();g.moveTo(cx,y+h*.52);g.lineTo(cx,y+h*.82);g.moveTo(cx-w*.065,y+h*.55);g.lineTo(cx-w*.03,y+h*.7);g.moveTo(cx+w*.065,y+h*.55);g.lineTo(cx+w*.03,y+h*.7);g.stroke();
 // Four engine ports, visibly separated from the main hull.
 for(const side of [-1,1])for(const offset of [.25,.39]){
  const ex=cx+side*w*offset;
  g.shadowBlur=7;g.shadowColor=glow;g.fillStyle='#0a1722';g.strokeStyle=highlight;g.lineWidth=1.25;
  g.beginPath();g.ellipse(ex,y+h*.69,w*.043,h*.105,0,0,Math.PI*2);g.fill();g.stroke();
  g.fillStyle='#263b48';g.beginPath();g.ellipse(ex,y+h*.705,w*.031,h*.077,0,0,Math.PI*2);g.fill();
  g.fillStyle='#07131e';g.beginPath();g.ellipse(ex,y+h*.735,w*.023,h*.052,0,0,Math.PI*2);g.fill();
  g.fillStyle='#9af8ff';g.shadowBlur=12;g.beginPath();g.ellipse(ex,y+h*.74,w*.012,h*.031,0,0,Math.PI*2);g.fill();
 }
 g.restore();
}
function drawPremiumShipDetails(g,x,y,w,h,shape,highlight,glow){if(shape==='astralTitan'){drawAstralTitanArchitecture(g,x,y,w,h,highlight,glow);return}if(shape!=='phantom'&&shape!=='supernova')return;const cx=x+w/2;g.save();g.lineJoin='round';g.lineCap='round';g.shadowBlur=shape==='phantom'?8:shape==='astralTitan'?18:10;g.shadowColor=glow;const wing=(mirror)=>{g.save();if(mirror){g.translate(cx*2,0);g.scale(-1,1)}g.beginPath();if(shape==='phantom'){g.moveTo(cx-5,y+h*.28);g.lineTo(x+w*.24,y+h*.16);g.lineTo(x+w*.075,y+h*.08);g.lineTo(x+w*.2,y+h*.49);g.lineTo(cx-7,y+h*.66);g.lineTo(x+w*.34,y+h*.43);g.closePath();g.fillStyle='#17162e';g.fill();g.strokeStyle=highlight;g.lineWidth=1.15;g.stroke();g.beginPath();g.moveTo(x+w*.19,y+h*.18);g.lineTo(x+w*.29,y+h*.39);g.lineTo(cx-8,y+h*.51);g.stroke();g.beginPath();g.moveTo(x+w*.105,y+h*.12);g.lineTo(x+w*.19,y+h*.25);g.stroke();g.fillStyle=glow;g.globalAlpha=.9;g.beginPath();g.arc(x+w*.22,y+h*.31,1.8,0,Math.PI*2);g.fill()}else{g.moveTo(cx-6,y+h*.3);g.lineTo(x+w*.2,y+h*.19);g.lineTo(x+w*.045,y+h*.28);g.lineTo(x+w*.2,y+h*.53);g.lineTo(cx-8,y+h*.7);g.lineTo(x+w*.31,y+h*.53);g.closePath();g.fillStyle='#49331c';g.fill();g.strokeStyle=highlight;g.lineWidth=1.25;g.stroke();g.beginPath();g.moveTo(x+w*.11,y+h*.3);g.lineTo(x+w*.27,y+h*.4);g.lineTo(cx-9,y+h*.48);g.stroke();g.beginPath();g.moveTo(x+w*.19,y+h*.23);g.lineTo(x+w*.27,y+h*.31);g.stroke();g.fillStyle='#6ffff0';g.shadowColor='#65fff0';g.shadowBlur=7;g.beginPath();g.arc(x+w*.22,y+h*.38,2.1,0,Math.PI*2);g.fill()}g.restore()};wing(false);wing(true);g.shadowBlur=shape==='phantom'?10:13;g.shadowColor=glow;g.beginPath();g.moveTo(cx,y-7);g.lineTo(cx+w*.075,y+h*.26);g.lineTo(cx+w*.045,y+h*.7);g.lineTo(cx,y+h+3);g.lineTo(cx-w*.045,y+h*.7);g.lineTo(cx-w*.075,y+h*.26);g.closePath();const core=g.createLinearGradient(cx-w*.07,y,cx+w*.07,y+h);if(shape==='phantom'){core.addColorStop(0,'#e8dcff');core.addColorStop(.42,'#8468df');core.addColorStop(1,'#28204f')}else{core.addColorStop(0,'#fff2ad');core.addColorStop(.4,'#d49a37');core.addColorStop(1,'#70451f')}g.fillStyle=core;g.fill();g.strokeStyle=highlight;g.lineWidth=1.1;g.stroke();g.shadowBlur=shape==='phantom'?13:16;g.shadowColor=glow;g.fillStyle=shape==='phantom'?'#d8c6ff':'#8cfff0';g.beginPath();g.ellipse(cx,y+h*.36,w*.075,h*.115,0,0,Math.PI*2);g.fill();g.fillStyle='#ffffff';g.globalAlpha=.85;g.beginPath();g.ellipse(cx,y+h*.35,w*.032,h*.07,0,0,Math.PI*2);g.fill();g.globalAlpha=1;g.strokeStyle=highlight;g.lineWidth=.8;g.beginPath();g.moveTo(cx,y+h*.54);g.lineTo(cx,y+h*.79);g.moveTo(cx-w*.055,y+h*.55);g.lineTo(cx-w*.025,y+h*.7);g.moveTo(cx+w*.055,y+h*.55);g.lineTo(cx+w*.025,y+h*.7);g.stroke();if(shape==='supernova'){g.shadowBlur=12;g.shadowColor='#6ffff0';g.fillStyle='#72fff0';for(const side of [-1,1]){g.beginPath();g.ellipse(cx+side*w*.31,y+h*.48,w*.035,h*.085,0,0,Math.PI*2);g.fill()}}g.restore()}
function drawShopPreviews(grid=shopGrid){grid.querySelectorAll('canvas.skin-preview').forEach(canvas=>{const skin=skinDefs.find(s=>canvas.classList.contains('shape-'+s.shape));if(!skin)return;const c=canvas.getContext('2d');c.setTransform(2,0,0,2,0,0);c.clearRect(0,0,150,90);const x=19,y=skin.shape==='astralTitan'?26:13,w=112,h=skin.shape==='astralTitan'?48:60,cx=x+w/2;if(['shadowGhost','starGuardian','phantom','supernova','astralTitan'].includes(skin.shape)){drawCrystalShipExhaust(c,x,y,w,h,skin.shape,skin.highlight,skin.glow,0,false)}else{c.save();c.globalCompositeOperation='lighter';c.shadowBlur=15;c.shadowColor=skin.glow;const flame=c.createLinearGradient(0,y+h,0,y+h+20);flame.addColorStop(0,'#ffffff');flame.addColorStop(.22,skin.highlight);flame.addColorStop(.65,skin.glow);flame.addColorStop(1,'#ff8b4a00');c.fillStyle=flame;c.beginPath();c.moveTo(cx-3,y+h);c.quadraticCurveTo(cx-6,y+h+6.5,cx,y+h+13);c.quadraticCurveTo(cx+6,y+h+6.5,cx+3,y+h);c.closePath();c.fill();c.fillStyle='#e9ffff';c.beginPath();c.moveTo(cx-1.5,y+h);c.quadraticCurveTo(cx-2,y+h+4,cx,y+h+15);c.quadraticCurveTo(cx+2,y+h+4,cx+1.5,y+h);c.closePath();c.fill();for(let i=0;i<3;i++){c.globalAlpha=.48+i*.12;c.fillStyle=i===1?'#ffffff':skin.highlight;c.beginPath();c.arc(cx+(i-1)*5,y+h+14+i*2.5,1.35-i*.18,0,Math.PI*2);c.fill()}c.restore()}c.save();c.shadowBlur=18;c.shadowColor=skin.glow;c.fillStyle=skin.color;c.beginPath();if(skin.shape==='interceptor'){c.moveTo(cx,y-8);c.lineTo(x+w*.61,y+h*.28);c.lineTo(x+w+8,y+h*.12);c.lineTo(x+w*.82,y+h*.66);c.lineTo(x+w*.68,y+h*.72);c.lineTo(x+w*.62,y+h);c.lineTo(cx,y+h*.82);c.lineTo(x+w*.38,y+h);c.lineTo(x+w*.32,y+h*.72);c.lineTo(x+w*.18,y+h*.66);c.lineTo(x-8,y+h*.12);c.lineTo(x+w*.39,y+h*.28)}else if(skin.shape==='dart'){c.moveTo(cx,y-12);c.lineTo(x+w*.72,y+h*.42);c.lineTo(x+w*.94,y+h*.72);c.lineTo(x+w*.59,y+h*.65);c.lineTo(cx,y+h+7);c.lineTo(x+w*.41,y+h*.65);c.lineTo(x+w*.06,y+h*.72);c.lineTo(x+w*.28,y+h*.42)}else if(skin.shape==='butterfly'){c.moveTo(cx,y+2);c.lineTo(x+w*.66,y+h*.2);c.lineTo(x+w+4,y+h*.08);c.lineTo(x+w*.87,y+h*.55);c.lineTo(x+w*.68,y+h*.82);c.lineTo(x+w*.58,y+h*.58);c.lineTo(cx,y+h+4);c.lineTo(x+w*.42,y+h*.58);c.lineTo(x+w*.32,y+h*.82);c.lineTo(x+w*.13,y+h*.55);c.lineTo(x-4,y+h*.08);c.lineTo(x+w*.34,y+h*.2)}else if(skin.shape==='phantom'){c.moveTo(cx,y-13);c.lineTo(x+w*.58,y+h*.22);c.lineTo(x+w+7,y+h*.02);c.lineTo(x+w*.79,y+h*.48);c.lineTo(x+w*.69,y+h*.42);c.lineTo(cx+4,y+h+7);c.lineTo(cx,y+h*.62);c.lineTo(cx-4,y+h+7);c.lineTo(x+w*.31,y+h*.42);c.lineTo(x+w*.21,y+h*.48);c.lineTo(x-7,y+h*.02);c.lineTo(x+w*.42,y+h*.22)}else if(skin.shape==='supernova'){c.moveTo(cx,y-12);c.lineTo(x+w*.58,y+h*.18);c.lineTo(x+w+9,y+h*.28);c.lineTo(x+w*.83,y+h*.52);c.lineTo(x+w*.72,y+h*.48);c.lineTo(x+w*.66,y+h*.86);c.lineTo(cx,y+h+8);c.lineTo(x+w*.34,y+h*.86);c.lineTo(x+w*.28,y+h*.48);c.lineTo(x+w*.17,y+h*.52);c.lineTo(x-9,y+h*.28);c.lineTo(x+w*.42,y+h*.18)}else if(skin.shape==='shadowGhost'){c.moveTo(cx,y-14);c.lineTo(x+w*.6,y+h*.2);c.lineTo(x+w+10,y+h*.08);c.lineTo(x+w*.76,y+h*.53);c.lineTo(cx,y+h+10);c.lineTo(x+w*.24,y+h*.53);c.lineTo(x-10,y+h*.08);c.lineTo(x+w*.4,y+h*.2)}else if(skin.shape==='astralTitan'){c.moveTo(cx,y-18);c.lineTo(x+w*.64,y+h*.12);c.lineTo(x+w*.98,y+h*.08);c.lineTo(x+w*.88,y+h*.29);c.lineTo(x+w*.99,y+h*.43);c.lineTo(x+w*.77,y+h*.48);c.lineTo(x+w*.69,y+h*.72);c.lineTo(x+w*.61,y+h*.68);c.lineTo(cx,y+h+12);c.lineTo(x+w*.39,y+h*.68);c.lineTo(x+w*.31,y+h*.72);c.lineTo(x+w*.23,y+h*.48);c.lineTo(x+w*.01,y+h*.43);c.lineTo(x+w*.12,y+h*.29);c.lineTo(x+w*.02,y+h*.08);c.lineTo(x+w*.36,y+h*.12)}else if(skin.shape==='starGuardian'){c.moveTo(cx,y-12);c.lineTo(x+w*.68,y+h*.28);c.lineTo(x+w+8,y+h*.24);c.lineTo(x+w*.75,y+h*.56);c.lineTo(cx,y+h+8);c.lineTo(x+w*.25,y+h*.56);c.lineTo(x-8,y+h*.24);c.lineTo(x+w*.32,y+h*.28)}else{c.moveTo(cx,y-9);c.lineTo(x+w*.7,y+h*.38);c.lineTo(x+w*.62,y+h*.72);c.lineTo(x+w*.56,y+h*.66);c.lineTo(cx,y+h+5);c.lineTo(x+w*.44,y+h*.66);c.lineTo(x+w*.38,y+h*.72);c.lineTo(x+w*.3,y+h*.38)}c.closePath();c.fill();drawPremiumShipDetails(c,x,y,w,h,skin.shape,skin.highlight,skin.glow);drawCrystalShipDetails(c,x,y,w,h,skin.shape,skin.highlight,skin.glow);c.shadowBlur=0;c.fillStyle=skin.highlight;c.beginPath();c.ellipse(cx,y+7,skin.shape==='butterfly'?17:13,5,0,0,Math.PI*2);c.fill();if(skin.shape!=='astralTitan'){c.globalAlpha=.7;c.fillRect(cx-7,y+h+3,14,4)}c.restore()})}function renderShop(mode='hangar'){
 const selectedDef=skinDefs.find(s=>s.id===selectedSkin)||skinDefs[0];
 if(mode==='hangar')setHudText(document.querySelector('#shopSelectedLabel'),'Выбран: '+selectedDef.name+' · '+selectedDef.lives+' сердца · скорость '+Math.round(selectedDef.speed*100)+'%');
 const renderCards=list=>list.map(s=>{
  const temporaryTitanTest=s.id==='astralTitan',owned=ownedSkins.includes(s.id)||(temporaryTitanTest&&TEMPORARY_TITAN_TEST_UNLOCK),selected=selectedSkin===s.id,premium=s.currency==='premium',crystal=s.currency==='crystal',wallet=crystal?crystalBalance:credits,priceLabel=crystal?'💎 '+s.price+' кристаллов':s.price+' кредитов',label=temporaryTitanTest&&TEMPORARY_TITAN_TEST_UNLOCK?(selected?'Выбрано':'Выбрать · ТЕСТ'):premium?'СКОРО · ПРЕМИУМ':selected?'Выбрано':owned?'Выбрать':wallet>=s.price?'Купить · '+priceLabel:'Нужно '+priceLabel;
  const specs='<div class="shop-specs"><div class="shop-spec"><b>⚡ Скорость · '+Math.round(s.speed*100)+'%</b><span class="spec-track"><i style="width:'+Math.min(100,s.speed/1.2*100)+'%"></i></span></div><div class="shop-spec"><b>❤️ Запас жизни · '+s.lives+'</b><span class="spec-track"><i style="width:'+s.lives/5*100+'%"></i></span></div><div class="shop-spec"><b>🛡️ Защита</b>'+(s.premium?'Усиленная · параметры настраиваются':s.damageTaken===1?'−½ сердца за удар':s.id==='gold'?'1 автощит на уровень':'обычная')+'<span class="spec-track"><i style="width:'+(s.premium?100:s.damageTaken===1?100:s.id==='gold'?78:45)+'%"></i></span></div><div class="shop-spec"><b>🧲 Притяжение · '+(s.magnetRadius?s.magnetRadius:'—')+'</b><span class="spec-track"><i style="width:'+(s.magnetRadius?s.magnetRadius/180*100:0)+'%"></i></span></div><div class="shop-spec shop-ability"><b>✦ Особая способность</b>'+escapeHTML(s.ability)+'</div></div>';
  const perks=s.id==='phantom'?'<div class="shop-perks"><span class="shop-perk">♥ +1 ЖИЗНЬ</span></div>':s.id==='supernova'?'<div class="shop-perks"><span class="shop-perk">♥ +1 ЖИЗНЬ</span><span class="shop-perk armored">🛡 БРОНЯ · −½ СЕРДЦА</span></div>':'';
  let upgrades='';if(['shadowGhost','starGuardian'].includes(s.id)){const tier=shipUpgrades[s.id]||0,levels=['I','II','III'],effects=s.id==='shadowGhost'?['Защита 2,5 с','Защита 3 с','Защита 3,5 с']:['Радиус 200 px','Длительность 3 с','Радиус 230 px · длительность 3,5 с'];upgrades='<div class="ship-upgrades"><h4>ВЕТКА УЛУЧШЕНИЙ · '+tier+'/3</h4><p>Перезарядка: '+shipAbilityStats(s.id).cooldown+' сек.</p><div class="ship-upgrade-buttons">'+levels.map((lv,i)=>'<button type="button" data-ship-upgrade="'+escapeHTML(s.id)+'" data-upgrade-tier="'+(i+1)+'" '+(!owned||tier!==i||crystalBalance<[150,250,400][i]?'disabled':'')+'>'+(tier>i?'✓ ':'')+lv+' · '+[150,250,400][i]+' 💎<br>'+effects[i]+'</button>').join('')+'</div></div>'}
  return '<article class="shop-item '+(selected?'selected ':'')+(crystal?'crystal-ship':'')+(premium?' premium-ship':'')+'" style="--skin-color:'+safeCssColor(s.color)+';--skin-highlight:'+safeCssColor(s.highlight)+';--skin-glow:'+safeCssColor(s.glow)+'"><canvas class="skin-preview shape-'+escapeHTML(s.shape)+'" width="300" height="180" role="img" aria-label="Корабль '+escapeHTML(s.name)+'"></canvas><h3>'+escapeHTML(s.name)+'</h3><p>'+escapeHTML(s.desc)+'</p>'+specs+perks+upgrades+'<button type="button" data-skin="'+escapeHTML(s.id)+'" '+((premium&&!(s.id==='astralTitan'&&TEMPORARY_TITAN_TEST_UNLOCK))||selected||(!owned&&wallet<s.price)?'disabled':'')+'>'+label+'</button></article>'
 }).join('');
 const regular=skinDefs.filter(s=>s.currency!=='crystal'&&s.currency!=='premium'),crystalShips=skinDefs.filter(s=>s.currency==='crystal'),premiumShips=skinDefs.filter(s=>s.currency==='premium');
 const available=list=>list.filter(s=>(ownedSkins.includes(s.id)||(s.id==='astralTitan'&&TEMPORARY_TITAN_TEST_UNLOCK))===(mode==='hangar'));
 const groups=[['КОРАБЛИ ЗА КРЕДИТЫ',available(regular)],['ОСОБЫЕ КОРАБЛИ · ЗА КРИСТАЛЛЫ',available(crystalShips)],...(mode==='hangar'?[['ПРЕМИАЛЬНЫЙ ФЛАГМАН',available(premiumShips)]]:[])];
 const target=mode==='hangar'?shopGrid:shipMarketGrid;
 target.innerHTML=groups.filter(([,list])=>list.length).map(([heading,list])=>'<div class="shop-section-heading">'+escapeHTML(heading)+'</div>'+renderCards(list)).join('')||'<div class="shop-empty" style="grid-column:1/-1;text-align:center;padding:54px 18px 62px;color:#c6d8ef"><div style="font-size:clamp(20px,3vw,28px);font-weight:900;letter-spacing:.06em;color:#b9eaff;text-shadow:0 0 18px #65cfff55">🚀 ПОКА НЕТ НОВЫХ КОРАБЛЕЙ</div><p style="margin:14px 0 6px;font-size:15px">Но скоро здесь появятся новые звёздные машины!</p><p style="margin:0;color:#8fa7c7;font-size:12px">Следи за обновлениями, пилот.</p></div>';
 drawShopPreviews(target);
}function showMenuScreen(screen='menu'){updateWalletUI();document.body.classList.add('menu-active');overlay.classList.remove('levelup-mode');document.querySelector('#levelupReward').hidden=true;statsEl.classList.remove('visible');document.querySelector('#achievementPanel').classList.remove('visible');gamePanel.hidden=true;overlay.hidden=false;overlay.classList.add('fullscreen-menu');menuScreen.hidden=screen!=='menu';shopScreen.hidden=screen!=='shop';shipMarketScreen.hidden=screen!=='shipMarket';storeScreen.hidden=screen!=='store';galaxyScreen.hidden=screen!=='galaxy';recordsScreen.hidden=screen!=='records';settingsScreen.hidden=screen!=='settings';if(screen==='settings')syncGraphicsSettings();if(screen==='shop')renderShop('hangar');if(screen==='shipMarket'){renderShop('market');drawShopPreviews(document.querySelector('.premium-ship-visual'));}if(screen==='store')renderStore();if(screen==='galaxy')renderGalaxyMap();if(screen==='records')renderHallOfFame()}
function launchSelectedShip(levelNumber=1){const chosen=gameCatalog.levels[Math.max(0,Math.min(gameCatalog.levels.length-1,Number(levelNumber)-1))];if(chosen)selectGalaxyWorld(chosen.worldId);renderShipAbility();document.body.classList.remove('menu-active');overlay.classList.remove('fullscreen-menu');menuScreen.hidden=true;shopScreen.hidden=true;shipMarketScreen.hidden=true;storeScreen.hidden=true;galaxyScreen.hidden=true;recordsScreen.hidden=true;settingsScreen.hidden=true;gamePanel.hidden=false;start(levelNumber)}document.querySelector('#menuPlay').addEventListener('click',()=>showMenuScreen('galaxy'));document.querySelector('#shopLaunch').addEventListener('click',launchSelectedShip);
document.querySelector('#menuShop').addEventListener('click',()=>showMenuScreen('shop'));document.querySelector('#menuShipMarket').addEventListener('click',()=>showMenuScreen('shipMarket'));
document.querySelector('#menuStore').addEventListener('click',()=>showMenuScreen('store'));
document.querySelector('#storeBack').addEventListener('click',()=>showMenuScreen('menu'));
storeScreen.addEventListener('click',e=>{const button=e.target.closest('button[data-store-item]');if(!button||button.disabled)return;if(button.dataset.storeRuns)buyStoreItem(button.dataset.storeItem,Number(button.dataset.storeRuns));else if(button.dataset.storePack)buyStoreItem(button.dataset.storeItem,null,Number(button.dataset.storePack));else if(button.dataset.storePermanent)buyStoreItem(button.dataset.storeItem)});
document.querySelector('#menuRecords').addEventListener('click',()=>showMenuScreen('records'));
document.querySelector('#menuSettings').addEventListener('click',()=>showMenuScreen('settings'));
document.querySelector('#settingsBack').addEventListener('click',()=>showMenuScreen('menu'));
settingsScreen.addEventListener('click',e=>{const button=e.target.closest('[data-graphics-quality]');if(button)setGraphicsQuality(button.dataset.graphicsQuality)});
document.querySelector('#menuGalaxy').addEventListener('click',()=>showMenuScreen('galaxy'));
document.querySelector('#galaxyBack').addEventListener('click',()=>showMenuScreen('menu'));
document.querySelector('#galaxyWorldBack').addEventListener('click',()=>{const detail=document.querySelector('#galaxyWorldDetail');detail.hidden=true;detail.dataset.worldId='';});
document.querySelector('#galaxyWorldGrid').addEventListener('click',e=>{const card=e.target.closest('button[data-world-id]');if(card&&!card.disabled)openGalaxyWorld(card.dataset.worldId)});
document.querySelector('#galaxyWorldLevels').addEventListener('click',e=>{const button=e.target.closest('button[data-launch-level]');if(button&&!button.disabled)launchCampaignLevel(button.dataset.launchLevel)});

document.querySelector('#shopBack').addEventListener('click',()=>showMenuScreen('menu'));document.querySelector('#shipMarketBack').addEventListener('click',()=>showMenuScreen('menu'));
document.querySelector('#recordsBack').addEventListener('click',()=>showMenuScreen('menu'));
function silenceGameAudio(){stopIntroEngine();if(audio&&audio.state!=='closed'){try{audio.suspend()}catch{}}}
document.querySelector('#homeBtn').addEventListener('click',()=>{cancelAnimationFrame(raf);raf=0;mode='ready';keys.left=keys.right=false;silenceGameAudio();showMenuScreen('menu')});
function handleShipGridClick(e){const upgrade=e.target.closest('button[data-ship-upgrade]');if(upgrade){const id=upgrade.dataset.shipUpgrade,tier=Number(upgrade.dataset.upgradeTier),cost=[150,250,400][tier-1];if(!['shadowGhost','starGuardian'].includes(id)||!ownedSkins.includes(id)||tier!==(shipUpgrades[id]||0)+1||crystalBalance<cost)return;if(!confirm('Купить улучшение '+tier+' уровня за '+cost+' кристаллов?'))return;crystalBalance-=cost;saveCrystalBalance();shipUpgrades[id]=tier;saveShop();updateWalletUI();renderShop();renderShipAbility();return}const button=e.target.closest('button[data-skin]');if(!button)return;const skin=skinDefs.find(s=>s.id===button.dataset.skin);if(!skin)return;if(ownedSkins.includes(skin.id)||(skin.id==='astralTitan'&&TEMPORARY_TITAN_TEST_UNLOCK)){selectedSkin=skin.id}else{const crystal=skin.currency==='crystal',wallet=crystal?crystalBalance:credits;if(wallet<skin.price)return;if(!confirm('Купить корабль «'+skin.name+'» за '+skin.price+(crystal?' кристаллов':' кредитов')+'?'))return;if(crystal){crystalBalance-=skin.price;saveCrystalBalance()}else credits-=skin.price;ownedSkins.push(skin.id);selectedSkin=skin.id}if(!(skin.id==='astralTitan'&&TEMPORARY_TITAN_TEST_UNLOCK))saveShop();updateWalletUI();if(shipMarketScreen&&!shipMarketScreen.hidden)showMenuScreen('shop');else renderShop('hangar');renderShop('market');renderShipAbility();draw()}
shopGrid.addEventListener('click',handleShipGridClick);shipMarketGrid.addEventListener('click',handleShipGridClick);shipMarketScreen.addEventListener('click',handleShipGridClick);
updateWalletUI();
syncGraphicsSettings();
showMenuScreen('menu');
draw();
})();
