// Candidate controller, no localStorage writes. Runtime bridge must keep guest
// economy separate and fail closed while account data is unknown or pending.
import {validateEarnedState,validateEarnedAction,validateRunProof} from './release-earned-economy-client.mjs';
const copy=x=>structuredClone(x);
export function createEarnedWalletController({client,bridge,onChange=()=>{},newId=()=>crypto.randomUUID(),replayRuns=false}){
  let account=null,generation=0,snapshot=null,pending=false,status='guest',invalid=false,bridgeFailed=false;
  let progress=null,run=null,startRequest=null,finishProof=null;
  const replayEnabled=replayRuns===true;
  if(replayEnabled&&typeof bridge.applyVerifiedProfile!=='function')throw Error('Verified profile bridge required');
  const notify=()=>onChange();
  function observe(){
    const a=client.account();
    if(a===account)return;
    generation++;account=a;snapshot=null;progress=null;run=null;startRequest=null;finishProof=null;pending=false;invalid=false;bridgeFailed=false;status=a?'read-required':'guest';
    try{bridge.setAccount(a);}catch{bridgeFailed=true;invalidate('bridge-failed');}notify();
  }
  function ensure(a,g){observe();if(g!==generation||a!==account)throw Error('session-changed');}
  function invalidate(reason){snapshot=null;progress=null;invalid=true;status=reason;bridge.clearEarned();notify();}
  function state(){observe();return {account,pending,status,ready:!!snapshot&&!invalid&&!pending,snapshot:snapshot?copy(snapshot):null,...(replayEnabled?{progress:progress?copy(progress):null,run:run?copy(run):null,startUncertain:!!startRequest,finishUncertain:!!finishProof,canShop:!!snapshot&&!invalid&&!pending&&!run&&!startRequest&&!finishProof}:{})};}
  function setSnapshot(s){
    const checked=copy(validateEarnedState(s));
    if(snapshot&&checked.version<snapshot.version)throw Error('stale-wallet');
    bridge.applyEarned(copy(checked));snapshot=checked;invalid=false;status='ready';
  }
  function setProfile(p){
    const checked=copy(validateEarnedState(p.state));
    if(!p.progress||snapshot&&checked.version<snapshot.version)throw Error('stale-profile');
    const verified=copy(p.progress);
    bridge.applyVerifiedProfile({state:copy(checked),progress:copy(verified)});
    snapshot=checked;progress=verified;invalid=false;status='ready';
  }
  async function refresh(){
    observe();if(!account||pending||bridgeFailed||run||startRequest||finishProof)throw Error('wallet-unavailable');
    const a=account,g=generation;pending=true;notify();
    try{const economy=client.economy();const s=await (replayEnabled?economy.loadProfile():economy.load());ensure(a,g);if(replayEnabled)setProfile(s);else setSnapshot(s);}
    catch(error){if(g===generation)invalidate('read-failed');throw error;}
    finally{if(g===generation){pending=false;notify();}}
    return state();
  }
  async function execute(action){
    observe();validateEarnedAction(action);
    if(!account||pending||invalid||!snapshot||run||startRequest||finishProof)throw Error('wallet-unavailable');
    const a=account,g=generation,base=snapshot.version,id=newId();pending=true;notify();
    try{
      const result=await client.economy().execute(action,base,id);ensure(a,g);
      if(result.conflict){invalidate('conflict');return result;}
      if(result.denied){status=result.denied;notify();return result;}
      setSnapshot(result.state);return result;
    }catch(error){if(g===generation)invalidate('write-uncertain');throw error;}
    finally{if(g===generation){pending=false;notify();}}
  }
  // One controller owns both shopping and runs. An uncertain network response
  // is retried using the same operation ID / exact proof, never a new award.
  async function startRun(stage,previousRunId=null){
    observe();if(!replayEnabled||!account||pending||bridgeFailed||run||finishProof)throw Error('run-unavailable');
    if(!Number.isSafeInteger(stage)||stage<1||stage>8||previousRunId!==null&&typeof previousRunId!=='string')throw Error('invalid-stage');
    if(startRequest){
      if(startRequest.stage!==stage||startRequest.previousRunId!==previousRunId)throw Error('retry-original-start');
    }else{
      if(invalid||!snapshot||!progress)throw Error('run-unavailable');
      startRequest={id:newId(),baseVersion:snapshot.version,stage,previousRunId};
    }
    const a=account,g=generation,input=copy(startRequest);pending=true;notify();
    try{
      const e=client.economy(),result=await e.issueRun(input);ensure(a,g);
      if(result.conflict||result.denied){startRequest=null;invalidate(result.conflict?'conflict':result.denied);return result;}
      if(!result.effect||result.effect.id!==input.id||result.effect.spec.stage!==stage)throw Error('invalid-issued-run');
      if(!progress){const p=await e.loadProfile();ensure(a,g);if(p.state.version<result.state.version)throw Error('stale-profile');setProfile(p);}else setSnapshot(result.state);
      run=copy(result.effect);startRequest=null;status='run-active';return {run:copy(run),replayed:result.replayed};
    }catch(error){if(g===generation)invalidate('start-uncertain');throw error;}
    finally{if(g===generation){pending=false;notify();}}
  }
  async function finishRun(proof){
    observe();if(!replayEnabled||!account||pending||!run||startRequest||bridgeFailed)throw Error('run-unavailable');
    if(proof!==undefined){validateRunProof(proof);if(proof.id!==run.id)throw Error('foreign-run');if(finishProof&&JSON.stringify(finishProof)!==JSON.stringify(proof))throw Error('retry-original-proof');}
    if(!finishProof){if(!proof)throw Error('proof-required');finishProof=copy(proof);}
    const a=account,g=generation,input=copy(finishProof);pending=true;notify();
    try{
      const e=client.economy(),result=await e.finishRun(input);ensure(a,g);
      if(result.denied==='run_too_fast'){status='retry-finish';return result;}
      if(result.denied==='run_expired'){run=null;finishProof=null;invalidate('run_expired');return result;}
      if(result.conflict||result.denied){invalidate(result.conflict?'conflict':result.denied);return result;}
      const p=await e.loadProfile();ensure(a,g);
      if(p.state.version<result.state.version)throw Error('stale-profile');
      setProfile(p);run=null;finishProof=null;return {result:copy(result.effect.result),replayed:result.replayed};
    }catch(error){if(g===generation)invalidate('finish-uncertain');throw error;}
    finally{if(g===generation){pending=false;notify();}}
  }
  return Object.freeze({state,observe,refresh,execute,startRun,finishRun});
}
