// Isolated candidate only: in-memory transaction contract, no routes, DB or payments.
// An actual server run verifier and transactional D1 adapter must precede deployment.
const SHIPS=Object.freeze({gold:['credits',30],nebula:['credits',60],pulse:['credits',90],phantom:['credits',150],supernova:['credits',220],shadowGhost:['crystals',75],starGuardian:['crystals',100]});
const UPGRADES=[150,250,400];
const PERMANENT={navGuide:[120,180,260],stabilizer:[100,160],chronometer:[90,150]};
const TEMPORARY={engine:{5:[35,65,95],10:[60,110,160]},collector:{5:[30,55,80],10:[50,85,120]},scanner:{5:[55,80,110],10:[90,130,180]}};
const CONSUMABLES={shield:25,magnet:20};
const ACCOUNT=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const ID=/^[A-Za-z0-9._:-]{1,64}$/;
const int=n=>Number.isSafeInteger(n)&&n>=0;
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const has=(x,key)=>typeof key==='string'&&Object.hasOwn(x,key);
const clone=x=>structuredClone(x);
function check(ok,code){if(!ok)throw new Error(code);}
function initial(){return {version:0,wallet:{credits:0,crystals:0},owned:['mint'],selected:'mint',upgrades:{shadowGhost:0,starGuardian:0},modules:{shield:0,magnet:0,engine:0,collector:0,scanner:0,stabilizer:0,chronometer:0,navGuide:0},runs:{engine:0,collector:0,scanner:0}};}
function spend(s,currency,price){check(int(price)&&price>0,'invalid_catalog');check(s.wallet[currency]>=price,'insufficient_funds');s.wallet[currency]-=price;}
function command(c){
  check(c&&typeof c==='object'&&typeof c.id==='string'&&ID.test(c.id)&&int(c.baseVersion),'invalid_command');
  const common=['id','baseVersion','action'];
  switch(c.action){
    case 'buy_ship':case 'select_ship':case 'upgrade_ship':
      check(exact(c,[...common,'ship'])&&typeof c.ship==='string','invalid_command');
      return {id:c.id,baseVersion:c.baseVersion,action:c.action,ship:c.ship};
    case 'buy_module':
      check(typeof c.module==='string','invalid_command');
      if(has(PERMANENT,c.module)){check(exact(c,[...common,'module']),'invalid_command');return {id:c.id,baseVersion:c.baseVersion,action:c.action,module:c.module};}
      check((has(TEMPORARY,c.module)||has(CONSUMABLES,c.module))&&exact(c,[...common,'module','quantity'])&&[5,10].includes(c.quantity),'invalid_command');
      return {id:c.id,baseVersion:c.baseVersion,action:c.action,module:c.module,quantity:c.quantity};
    default:throw Error('invalid_action');
  }
}
function mutate(s,c){
  if(c.action==='buy_ship'){
    check(has(SHIPS,c.ship)&&!s.owned.includes(c.ship),'ship_unavailable');
    const [currency,price]=SHIPS[c.ship];spend(s,currency,price);s.owned.push(c.ship);s.selected=c.ship;
  }else if(c.action==='select_ship'){
    check(s.owned.includes(c.ship),'ship_unavailable');s.selected=c.ship;
  }else if(c.action==='upgrade_ship'){
    check(has(s.upgrades,c.ship)&&s.owned.includes(c.ship),'ship_unavailable');
    const tier=s.upgrades[c.ship];check(tier<UPGRADES.length,'max_tier');spend(s,'crystals',UPGRADES[tier]);s.upgrades[c.ship]++;
  }else{
    const id=c.module;
    if(has(PERMANENT,id)){const tier=s.modules[id];check(tier<PERMANENT[id].length,'max_tier');spend(s,'credits',PERMANENT[id][tier]);s.modules[id]++;}
    else if(has(TEMPORARY,id)){
      check(s.runs[id]+c.quantity<=30,'capacity');const tier=Math.min(3,s.modules[id]+1);spend(s,'credits',TEMPORARY[id][c.quantity][tier-1]);s.modules[id]=tier;s.runs[id]+=c.quantity;
    }else{check(s.modules[id]+c.quantity<=30,'capacity');spend(s,'credits',CONSUMABLES[id]*c.quantity);s.modules[id]+=c.quantity;}
  }
}
// Shared server-only transition functions for the disposable D1 adapter.
export {initial,command,mutate,check,int,ID,ACCOUNT};
export function consumeEquipment(s){const active={engine:0,collector:0,scanner:0,shield:false,magnet:false};
        for(const id of Object.keys(s.runs)){if(s.runs[id]>0){active[id]=s.modules[id];if(--s.runs[id]===0)s.modules[id]=0;}}
        for(const id of Object.keys(CONSUMABLES)){if(s.modules[id]>0){active[id]=true;s.modules[id]--;}}
        return active;}
export function creditVerifiedReward(s,credits,crystals){check(int(s.wallet.credits+credits)&&int(s.wallet.crystals+crystals),'balance_overflow');
        s.wallet.credits+=credits;s.wallet.crystals+=crystals;}
export function createEarnedEconomyCandidate(){
  const accounts=new Map();
  function record(account){check(typeof account==='string'&&ACCOUNT.test(account),'invalid_account');let r=accounts.get(account);if(!r){r={state:initial(),ops:new Map(),runs:new Set()};accounts.set(account,r);}return r;}
  function transact(r,key,fingerprint,base,change){
    const previous=r.ops.get(key);
    if(previous){check(previous.fingerprint===fingerprint,'operation_id_reused');return {replayed:true,version:r.state.version,appliedVersion:previous.version,state:clone(r.state),effect:clone(previous.effect)};}
    if(base!==null&&base!==r.state.version)return {conflict:true,version:r.state.version};
    check(r.state.version<Number.MAX_SAFE_INTEGER,'version_exhausted');
    const next=clone(r.state),effect=change(next);next.version++;
    r.state=next;r.ops.set(key,{fingerprint,version:next.version,effect:clone(effect)});return {replayed:false,version:next.version,state:clone(next),effect:clone(effect)};
  }
  return Object.freeze({
    // Caller will derive account from an authenticated session, never user JSON.
    read(account){return clone(record(account).state);},
    apply(account,input){const c=command(input);return transact(record(account),'command:'+c.id,JSON.stringify(c),c.baseVersion,s=>mutate(s,c));},
    // INTERNAL ONLY: neither of these methods is a client route.
    // A real server-issued run plus verified evidence are required before wiring.
    beginVerifiedRun(account,{runId,baseVersion}){
      check(typeof runId==='string'&&ID.test(runId)&&int(baseVersion),'invalid_run');
      const r=record(account);
      const result=transact(r,'run-start:'+runId,JSON.stringify({runId,baseVersion}),baseVersion,s=>{
        return consumeEquipment(s);
      });
      if(!result.conflict)r.runs.add(runId);return result;
    },
    finishVerifiedRun(account,verified){
      check(exact(verified,['runId','credits','crystals'])&&typeof verified.runId==='string'&&ID.test(verified.runId)&&int(verified.credits)&&int(verified.crystals),'invalid_verified_reward');
      const r=record(account);check(r.runs.has(verified.runId),'unknown_run');
      const {runId,credits,crystals}=verified;
      return transact(r,'run-finish:'+runId,JSON.stringify({runId,credits,crystals}),null,s=>{
        creditVerifiedReward(s,credits,crystals);
      });
    }
  });
}
