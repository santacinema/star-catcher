// Candidate client. Only the explicit preview account capability may expose it.
const SHIPS=['mint','gold','nebula','pulse','phantom','supernova','shadowGhost','starGuardian'];
const MODULES={shield:30,magnet:30,engine:3,collector:3,scanner:3,stabilizer:2,chronometer:2,navGuide:3};
const TEMPS=['engine','collector','scanner'],SPECIAL=['shadowGhost','starGuardian'];
const number=(n,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export function validateEarnedState(s){
  if(!exact(s,['version','wallet','owned','selected','upgrades','modules','runs'])||!number(s.version)||
    !exact(s.wallet,['credits','crystals'])||!number(s.wallet.credits)||!number(s.wallet.crystals)||
    !Array.isArray(s.owned)||!s.owned.includes('mint')||new Set(s.owned).size!==s.owned.length||s.owned.some(x=>!SHIPS.includes(x))||!s.owned.includes(s.selected)||
    !exact(s.upgrades,SPECIAL)||SPECIAL.some(x=>!number(s.upgrades[x],3)||(s.upgrades[x]>0&&!s.owned.includes(x)))||
    !exact(s.modules,Object.keys(MODULES))||Object.entries(MODULES).some(([x,max])=>!number(s.modules[x],max))||
    !exact(s.runs,TEMPS)||TEMPS.some(x=>!number(s.runs[x],30)||((s.runs[x]===0)!==(s.modules[x]===0))))throw Error('Invalid earned account state');
  return s;
}
const commandId=/^[A-Za-z0-9._:-]{1,64}$/;
export function validateRunProof(proof){if(!exact(proof,['id','frames'])||typeof proof.id!=='string'||!commandId.test(proof.id)||!Array.isArray(proof.frames)||!proof.frames.length||proof.frames.length>2100||proof.frames.some(f=>!Array.isArray(f)||f.length!==3||![-1,0,1].includes(f[0])||!Number.isSafeInteger(f[1])||f[1]<-1||f[1]>7220||![0,1].includes(f[2])))throw Error('Invalid run proof');return proof;}
export function validateEarnedAction(action){
  if(!action||typeof action!=='object')throw Error('Invalid earned action');
  if(['buy_ship','select_ship','upgrade_ship'].includes(action.action)){
    if(!exact(action,['action','ship'])||!SHIPS.includes(action.ship))throw Error('Invalid earned action');
  }else if(action.action==='buy_module'){
    const id=action.module;if(!Object.hasOwn(MODULES,id))throw Error('Invalid earned action');
    const permanent=['stabilizer','chronometer','navGuide'].includes(id);
    if(!exact(action,permanent?['action','module']:['action','module','quantity'])||(!permanent&&![5,10].includes(action.quantity)))throw Error('Invalid earned action');
  }else throw Error('Invalid earned action');
  return action;
}
const denialCodes=new Set(['ship_unavailable','max_tier','insufficient_funds','capacity','operation_id_reused','version_exhausted']);
export function createEarnedEconomyClient({request,newId=()=>crypto.randomUUID(),replayRuns=false}={}){
  if(typeof request!=='function')throw Error('Authenticated request required');
  async function load(){
    const r=await request('/api/earned-economy',{method:'GET'});if(!r.ok)throw Error('Earned account unavailable');
    const body=await r.json();if(!exact(body,['ok','state'])||body.ok!==true)throw Error('Invalid earned response');
    return validateEarnedState(body.state);
  }
  async function execute(action,baseVersion,id=newId()){
    validateEarnedAction(action);if(!number(baseVersion)||typeof id!=='string'||!commandId.test(id))throw Error('Invalid earned command');
    const r=await request('/api/earned-economy/command',{method:'POST',body:JSON.stringify({id,baseVersion,...action})});
    const body=await r.json();
    if(r.status===409){
      if(exact(body,['conflict','version'])&&body.conflict===true&&number(body.version))return {conflict:true,version:body.version};
      if(exact(body,['error'])&&denialCodes.has(body.error))return {denied:body.error};
      throw Error('Invalid conflict response');
    }
    if(!r.ok||typeof body.replayed!=='boolean'||!number(body.version))throw Error('Earned command failed');
    const state=validateEarnedState(body.state);if(state.version!==body.version||body.version<baseVersion+1||
      (body.replayed?(!number(body.appliedVersion)||body.appliedVersion!==baseVersion+1||body.appliedVersion>body.version):body.version!==baseVersion+1))throw Error('Invalid earned command version');
    return {state,replayed:body.replayed};
  }
  const idOk=id=>typeof id==='string'&&commandId.test(id);
  const allowReplay=()=>{if(replayRuns!==true)throw Error('Replay runs disabled');};
  async function loadProfile(){
    allowReplay();const r=await request('/api/earned-economy/profile',{method:'GET'});if(!r.ok)throw Error('Verified profile unavailable');
    const b=await r.json(),p=b.progress,a=p?.achievements;
    if(!exact(b,['ok','state','progress'])||b.ok!==true||!exact(p,['completed','bestScore','achievements'])||!number(p.completed,8)||!number(p.bestScore)||!exact(a,['unlocked','crystals','gold'])||!Array.isArray(a.unlocked)||new Set(a.unlocked).size!==a.unlocked.length||a.unlocked.some(x=>!['first','crystals','gold','clean','combo','winner'].includes(x))||!number(a.crystals)||!number(a.gold))throw Error('Invalid verified profile');
    return {state:validateEarnedState(b.state),progress:p};
  }
  async function runCommand(path,input){
    allowReplay();const r=await request('/api/earned-economy/run/'+path,{method:'POST',body:JSON.stringify(input)});
    const b=await r.json();
    if(r.status===409){
      if(exact(b,['conflict','version'])&&b.conflict===true&&number(b.version))return {conflict:true,version:b.version};
      if(exact(b,['error'])&&['stage_locked','run_already_active','invalid_continuation','run_expired','run_too_fast','operation_id_reused','version_exhausted'].includes(b.error))return {denied:b.error};
    }
    if(!r.ok||typeof b.replayed!=='boolean'||!number(b.version)||!exact(b,b.replayed?['replayed','version','appliedVersion','state','effect']:['replayed','version','state','effect']))throw Error('Run command failed');
    const state=validateEarnedState(b.state),installed=b.replayed?b.appliedVersion:b.version;
    if(state.version!==b.version||!number(installed)||installed<1||installed>b.version)throw Error('Invalid run version');
    if(path==='start'){
      const e=b.effect,s=e?.spec;
      if(installed!==input.baseVersion+1||!exact(e,['id','issuedAt','expiresAt','spec'])||e.id!==input.id||!number(e.issuedAt)||!number(e.expiresAt)||e.expiresAt-e.issuedAt!==300||!exact(s,['ruleset','stage','seed','ship','tier','active','carry'])||s.ruleset!=='star-catcher-earned-replay-v1'||s.stage!==input.stage||!number(s.seed,0xffffffff)||!s.seed||!SHIPS.includes(s.ship)||!number(s.tier,3))throw Error('Invalid issued run');
    }else{
      const e=b.effect,r=e?.result;
      if(!exact(e,['result'])||!exact(r,['stage','status','ticks','reward','stats','score','stageStars','achievements','carry'])||!number(r.stage,8)||r.stage<1||!['completed','lives','time'].includes(r.status)||r.ticks!==input.frames.length||!exact(r.reward,['credits','crystals'])||!number(r.reward.credits)||!number(r.reward.crystals)||!number(r.score))throw Error('Invalid completed run');
    }
    return {state,effect:b.effect,replayed:b.replayed};
  }
  async function issueRun(input){
    allowReplay();if(!exact(input,['id','baseVersion','stage','previousRunId'])||!idOk(input.id)||!number(input.baseVersion)||!number(input.stage,8)||input.stage<1||(input.previousRunId!==null&&!idOk(input.previousRunId)))throw Error('Invalid run request');
    return runCommand('start',structuredClone(input));
  }
  async function finishRun(proof){
    allowReplay();validateRunProof(proof);
    return runCommand('finish',structuredClone(proof));
  }
  return Object.freeze({load,execute,loadProfile,issueRun,finishRun});
}
