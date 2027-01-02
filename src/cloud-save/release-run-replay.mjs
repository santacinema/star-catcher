// Standalone deterministic stage-replay candidate. Not wired to any route or live game.
// Fixed 60 Hz simulation, separate seeded gameplay RNG; visual/audio RNG never enters it.
// The run spec is server-owned. The client supplies inputs only, not collisions or rewards.
export const RULESET='star-catcher-earned-replay-v1';
export const TICK_RATE=60;
const DT=1/TICK_RATE,W=800,H=500,PW=78,PH=42,PY=432,MAX_X=W-PW;
const AIM_SCALE=10;
const SHIPS=Object.freeze({
  mint:{speed:1,lives:3,damage:2},gold:{speed:1.04,lives:3,damage:2},
  nebula:{speed:1.16,lives:3,damage:2},pulse:{speed:1,lives:3,damage:2,magnetRadius:150,magnetPull:270},
  phantom:{speed:.88,lives:4,damage:2},supernova:{speed:.94,lives:4,damage:1},
  shadowGhost:{speed:1.08,lives:4,damage:1},starGuardian:{speed:1,lives:4,damage:1}
});
const TARGETS=[8,10,12,14,16,16,16,17];
const BONUSES=new Set(['gold','heart','magnet','shield']);
const ATTRACT=new Set(['star','crystal','gold','heart','shield','magnet']);
const PASSIVE_ATTRACT=new Set(['star','crystal','heart','gold']);
const COMBO_REWARD={3:1,5:1,8:2,12:3};
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const number=(n,max,min=0)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const finite=(n,min,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
const assert=(ok,code)=>{if(!ok)throw Error(code);};
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
export function stageRules(stage){
  assert(number(stage,TARGETS.length,1),'invalid_stage');
  return {stage,targetStars:TARGETS[stage-1],durationTicks:(stage<=5?30:35)*TICK_RATE,
    spawnPressure:stage<=6?(stage-1)*.055:.275+Math.min(.145,(stage-6)*.002),
    speedBonus:stage<=6?Math.min(60,(stage-1)*12):60+Math.min(15,(stage-6)*.18)};
}
export function shipRules(ship,tier){
  assert(typeof ship==='string'&&Object.hasOwn(SHIPS,ship)&&number(tier,3),'invalid_ship');
  const special=['shadowGhost','starGuardian'].includes(ship);
  assert(special||tier===0,'invalid_tier');
  const base=SHIPS[ship],ability=!special?null:ship==='shadowGhost'?
    {cooldown:[12,11,10,9][tier]*TICK_RATE,duration:[2,2.5,3,3.5][tier]*TICK_RATE,radius:0,strength:0}:
    {cooldown:[12,11,10,9][tier]*TICK_RATE,duration:(tier>=3?3.5:tier>=2?3:2.5)*TICK_RATE,radius:tier>=3?230:tier>=1?200:180,strength:240};
  return {...base,ability};
}
export function freshCarry(){return {elapsedTicks:0,bonusTicks:0,spawnTicks:0,hitCooldownTicks:0,playerX:(W-PW)/2,score:0};}
function validateCarry(c,stage){
  assert(exact(c,['elapsedTicks','bonusTicks','spawnTicks','hitCooldownTicks','playerX','score'])&&
    number(c.elapsedTicks,(stage-1)*35*TICK_RATE)&&number(c.bonusTicks,c.elapsedTicks)&&number(c.spawnTicks,54)&&c.spawnTicks<=c.elapsedTicks&&
    number(c.hitCooldownTicks,54)&&finite(c.playerX,0,MAX_X)&&number(c.score,1000000),'invalid_carry');
}
function validateSpec(spec){
  assert(exact(spec,['ruleset','stage','seed','ship','tier','active','carry'])&&spec.ruleset===RULESET&&number(spec.seed,0xffffffff,1),'invalid_spec');
  const rules=stageRules(spec.stage),ship=shipRules(spec.ship,spec.tier);
  assert(exact(spec.active,['engine','collector','scanner','shield','magnet'])&&['engine','collector','scanner'].every(k=>number(spec.active[k],3))&&typeof spec.active.shield==='boolean'&&typeof spec.active.magnet==='boolean','invalid_modules');
  validateCarry(spec.carry,spec.stage);return {rules,ship};
}
function seeded(seed){
  let x=seed>>>0;
  return ()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/4294967296;};
}
function validFrame(f){return Array.isArray(f)&&f.length===3&&[-1,0,1].includes(f[0])&&number(f[1],MAX_X*AIM_SCALE,-1)&&[0,1].includes(f[2]);}
export function createStageReplay(spec){
  spec=structuredClone(spec);
  const {rules,ship}=validateSpec(spec);const random=seeded(spec.seed),active={...spec.active};
  let tick=0,elapsedTicks=spec.carry.elapsedTicks,bonusTicks=spec.carry.bonusTicks,spawnTicks=spec.carry.spawnTicks,hitCooldown=spec.carry.hitCooldownTicks,
    playerX=spec.carry.playerX,score=spec.carry.score,credits=0,crystals=0,combo=0,stageStars=0,life=ship.lives*2,
    cooldown=0,ability=0,shield=active.shield,phoenix=true,magnet=active.magnet?10*TICK_RATE:0,scannerClock=0,scanner=null,
    damageTaken=false,status='playing',items=[],serial=0;
  const stats={stars:0,crystals:0,gold:0,bombsHit:0,bombsAvoided:0,missed:0,hearts:0,shields:0,magnets:0,shieldBlocks:0};
  const achievements=new Set();
  const speed=620*ship.speed*(1+active.engine*.05);
  function addScore(base){combo++;if(combo>=6)achievements.add('combo');score+=base*Math.min(3,1+Math.floor(combo/3));credits+=COMBO_REWARD[combo]||0;}
  function stageStar(){stageStars++;if(stageStars>=rules.targetStars){status='completed';combo=0;if(!damageTaken)achievements.add('clean');if(spec.stage===TARGETS.length)achievements.add('winner');}}
  function lose(){if(hitCooldown>0||status!=='playing'||spec.ship==='shadowGhost'&&ability>0)return;damageTaken=true;combo=0;hitCooldown=54;life=Math.max(0,life-ship.damage);if(!life)status='lives';}
  function spawn(){
    const elapsed=elapsedTicks*DT,pity=Math.min(.12,Math.max(0,(bonusTicks*DT-8)*.02)),bombBonus=Math.floor((spec.stage-1)/5)*.001,r=random();
    const type=r<.02?'gold':r<.10+pity*.25?'heart':r<.16+pity*.5?'magnet':r<.24+pity*.75?'shield':r<.38+pity*.75+bombBonus?'bomb':
      r<Math.min(.60+pity*.75+bombBonus,.48+elapsed*.003+pity*.75+bombBonus)?'crystal':'star';
    if(BONUSES.has(type))bonusTicks=0;
    items.push({id:++serial,type,x:24+random()*(W-48),y:-24,v:120+random()*35+Math.min(35,elapsed*.45)+rules.speedBonus,r:type==='crystal'?15:13,spin:random()*6});
  }
  function pull(o,cx,cy,limit){const dx=cx-o.x,dy=cy-o.y,dist=Math.hypot(dx,dy);if(dist<=limit){o.x=cx;o.y=cy;}else if(dist>0){o.x+=dx/dist*limit;o.y+=dy/dist*limit;}}
  function scan(){
    if(!active.scanner){scanner=null;scannerClock=0;return;}
    scannerClock++;
    if(!scanner&&scannerClock>=5*TICK_RATE){
      scannerClock=0;const radius=[0,220,280,340][active.scanner];let nearest=null,best=radius*radius;
      for(const o of items){if(o.type!=='star'||o.x+o.r<0||o.x-o.r>W||o.y+o.r<0||o.y-o.r>H)continue;const d=(o.x-(playerX+PW/2))**2+(o.y-(PY+PH/2))**2;if(d<=best){best=d;nearest=o;}}
      if(nearest)scanner=nearest;else scannerClock=4.75*TICK_RATE;
    }
    if(scanner)pull(scanner,playerX+PW/2,PY+PH/2,280*DT);
  }
  function frame(input){
    assert(validFrame(input),'invalid_input');assert(status==='playing','extra_input_after_terminal');
    const [direction,pointer,activate]=input;tick++;elapsedTicks++;bonusTicks++;
    if(pointer>=0)playerX=pointer/AIM_SCALE;
    if(activate&&cooldown===0&&ship.ability){cooldown=ship.ability.cooldown;ability=ship.ability.duration;}
    cooldown=Math.max(0,cooldown-1);ability=Math.max(0,ability-1);
    playerX=clamp(playerX+direction*speed*DT,0,MAX_X);
    spawnTicks++;if(spawnTicks*DT>=Math.max(.58,.9-elapsedTicks*DT*.002-rules.spawnPressure)){spawnTicks=0;spawn();}
    hitCooldown=Math.max(0,hitCooldown-1);magnet=Math.max(0,magnet-1);scan();
    const cx=playerX+PW/2,cy=PY+PH/2;
    for(const o of items){
      if(o!==scanner)o.y+=o.v*DT;o.spin+=DT*(o.type==='bomb'?1.2:o.type==='crystal'?1.8:.6);
      if(spec.ship==='starGuardian'&&ability>0&&ATTRACT.has(o.type)){
        const d=Math.hypot(cx-o.x,cy-o.y);if(d<=ship.ability.radius&&d>1)pull(o,cx,cy,ship.ability.strength*DT);
      }
      const radius=magnet>0?230:(ship.magnetRadius||0)+active.collector*18,pullSpeed=magnet>0?380:(ship.magnetPull||0)+active.collector*35;
      if(o!==scanner&&radius>0&&PASSIVE_ATTRACT.has(o.type)&&Math.abs(cx-o.x)<radius){const dx=cx-o.x;o.x+=Math.sign(dx)*Math.min(Math.abs(dx),pullSpeed*DT);}
    }
    items=items.filter(o=>{
      if(status!=='playing')return false;
      if(o.y+o.r>=PY&&o.y-o.r<=PY+PH&&o.x>=playerX-4&&o.x<=playerX+PW+4){
        switch(o.type){
          case 'bomb':
            if(spec.ship==='shadowGhost'&&ability>0)break;
            if(shield||spec.ship==='gold'&&phoenix){stats.shieldBlocks++;if(shield)shield=false;else phoenix=false;}
            else{stats.bombsHit++;lose();}break;
          case 'shield':stats.shields++;shield=true;break;
          case 'heart':stats.hearts++;if(life<ship.lives*2)life=Math.min(ship.lives*2,life+2);else addScore(2);break;
          case 'gold':stats.gold++;credits+=5;addScore(5);stageStar();break;
          case 'magnet':stats.magnets++;magnet=6*TICK_RATE;break;
          case 'crystal':stats.crystals++;crystals++;credits+=3;addScore(3);break;
          case 'star':stats.stars++;achievements.add('first');credits++;addScore(1);stageStar();break;
          default:throw Error('unknown_item');
        }return false;
      }
      if(o.y>=H+28){if(o.type==='bomb')stats.bombsAvoided++;if(o.type==='star'||o.type==='crystal'){stats.missed++;combo=0;if(o.type==='star')lose();}return false;}
      return true;
    });
    if(scanner&&!items.includes(scanner))scanner=null;
    if(status==='playing'&&tick>=rules.durationTicks)status='time';
    return view();
  }
  function view(){return {tick,stage:spec.stage,status,playerX,life,score,stageStars,combo,credits,crystals,cooldown,ability,shield,magnet,items:items.map(o=>({...o})),stats:{...stats}};}
  function result(){
    assert(status!=='playing','incomplete_run');
    return {stage:spec.stage,status,ticks:tick,reward:{credits,crystals},stats:{...stats},score,stageStars,achievements:[...achievements],
      carry:status==='completed'&&spec.stage<TARGETS.length?{elapsedTicks,bonusTicks,spawnTicks,hitCooldownTicks:hitCooldown,playerX,score}:null};
  }
  return Object.freeze({frame,view,result});
}
export function replayStage(spec,frames){
  const {rules}=validateSpec(spec);assert(Array.isArray(frames)&&frames.length>0&&frames.length<=rules.durationTicks,'invalid_frame_count');
  const sim=createStageReplay(spec);for(const input of frames)sim.frame(input);return sim.result();
}
