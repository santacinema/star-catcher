// Candidate controller, no localStorage writes. Runtime bridge must keep guest
// economy separate and fail closed while account data is unknown or pending.
import {validateEarnedState,validateEarnedAction} from './release-earned-economy-client.mjs';
const copy=x=>structuredClone(x);
export function createEarnedWalletController({client,bridge,onChange=()=>{},newId=()=>crypto.randomUUID()}){
  let account=null,generation=0,snapshot=null,pending=false,status='guest',invalid=false,bridgeFailed=false;
  const notify=()=>onChange();
  function observe(){
    const a=client.account();
    if(a===account)return;
    generation++;account=a;snapshot=null;pending=false;invalid=false;bridgeFailed=false;status=a?'read-required':'guest';
    try{bridge.setAccount(a);}catch{bridgeFailed=true;invalidate('bridge-failed');}notify();
  }
  function ensure(a,g){observe();if(g!==generation||a!==account)throw Error('session-changed');}
  function invalidate(reason){snapshot=null;invalid=true;status=reason;bridge.clearEarned();notify();}
  function state(){observe();return {account,pending,status,ready:!!snapshot&&!invalid&&!pending,snapshot:snapshot?copy(snapshot):null};}
  function setSnapshot(s){
    const checked=copy(validateEarnedState(s));
    if(snapshot&&checked.version<snapshot.version)throw Error('stale-wallet');
    bridge.applyEarned(copy(checked));snapshot=checked;invalid=false;status='ready';
  }
  async function refresh(){
    observe();if(!account||pending||bridgeFailed)throw Error('wallet-unavailable');
    const a=account,g=generation;pending=true;notify();
    try{const s=await client.economy().load();ensure(a,g);setSnapshot(s);}
    catch(error){if(g===generation)invalidate('read-failed');throw error;}
    finally{if(g===generation){pending=false;notify();}}
    return state();
  }
  async function execute(action){
    observe();validateEarnedAction(action);
    if(!account||pending||invalid||!snapshot)throw Error('wallet-unavailable');
    const a=account,g=generation,base=snapshot.version,id=newId();pending=true;notify();
    try{
      const result=await client.economy().execute(action,base,id);ensure(a,g);
      if(result.conflict){invalidate('conflict');return result;}
      if(result.denied){status=result.denied;notify();return result;}
      setSnapshot(result.state);return result;
    }catch(error){if(g===generation)invalidate('write-uncertain');throw error;}
    finally{if(g===generation){pending=false;notify();}}
  }
  return Object.freeze({state,observe,refresh,execute});
}
