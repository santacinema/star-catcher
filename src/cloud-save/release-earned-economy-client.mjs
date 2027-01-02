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
export function createEarnedEconomyClient({request,newId=()=>crypto.randomUUID()}={}){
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
  return Object.freeze({load,execute});
}
