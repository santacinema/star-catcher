// Disposable D1 adapter candidate. Not imported by worker.mjs or any public route.
import {initial,command,mutate,check,int,ID,ACCOUNT,consumeEquipment,creditVerifiedReward} from './release-earned-economy.mjs';
function accountId(account){check(typeof account==='string'&&ACCOUNT.test(account),'invalid_account');return account;}
const clone=x=>structuredClone(x);
export function createEarnedEconomyD1Candidate(db,{sessionHash=null,now=()=>Math.floor(Date.now()/1000)}={}){
  check(db&&typeof db.prepare==='function'&&typeof db.batch==='function','invalid_db');
  check(sessionHash===null||(typeof sessionHash==='string'&&/^[a-f0-9]{64}$/.test(sessionHash)),'invalid_session');
  // The restricted public adapter checks the bearer hash in the same SQL
  // statement as each state read and mutation, not just at initial route entry.
  const gate=sessionHash===null?'':' AND EXISTS(SELECT 1 FROM release_sessions z WHERE z.user_id=? AND z.token_hash=? AND z.expires_at>max(?,unixepoch()) AND z.revoked_at IS NULL)';
  const bindGate=(a,time)=>sessionHash===null?[]:[a,sessionHash,time];
  async function read(account){
    const a=accountId(account);
    const row=await db.prepare('SELECT e.state_json,e.version FROM release_users u LEFT JOIN release_earned_economy_candidate e ON e.user_id=u.id WHERE u.id=?'+gate).bind(a,...bindGate(a,now())).first();
    check(!!row,sessionHash===null?'unknown_account':'unauthorized');
    if(row.version===null)return initial();const s=JSON.parse(row.state_json);check(int(row.version)&&s.version===row.version,'invalid_persisted_state');return s;
  }
  async function receipt(a,key){return db.prepare('SELECT fingerprint,version,effect_json FROM release_earned_receipts_candidate WHERE user_id=? AND operation_key=?'+gate).bind(a,key,...bindGate(a,now())).first();}
  async function replay(a,row,fingerprint){
    check(row.fingerprint===fingerprint,'operation_id_reused');const state=await read(a);
    return {replayed:true,version:state.version,appliedVersion:row.version,state,effect:JSON.parse(row.effect_json)};
  }
  async function transact(a,key,fingerprint,base,change){
    a=accountId(a);
    const previous=await receipt(a,key);if(previous)return replay(a,previous,fingerprint);
    const current=await read(a);
    if(base!==null&&base!==current.version){const raced=await receipt(a,key);return raced?replay(a,raced,fingerprint):{conflict:true,version:current.version};}
    check(current.version<Number.MAX_SAFE_INTEGER,'version_exhausted');
    const next=clone(current);let effect;
    try{effect=change(next)??null;}catch(e){const raced=await receipt(a,key);if(raced)return replay(a,raced,fingerprint);throw e;}
    next.version++;
    // One atomic D1 batch. The conditional receipt INSERT is paired with
    // the exact state revision and operation key written by the CAS UPDATE.
    const time=now(),auth=bindGate(a,time);
    const statements=[
      db.prepare('INSERT INTO release_earned_economy_candidate(user_id,state_json,version,last_operation) SELECT id,?,0,NULL FROM release_users WHERE id=?'+gate+' ON CONFLICT(user_id) DO NOTHING').bind(JSON.stringify(initial()),a,...auth),
      db.prepare('UPDATE release_earned_economy_candidate SET state_json=?,version=?,last_operation=? WHERE user_id=? AND version=? AND NOT EXISTS(SELECT 1 FROM release_earned_receipts_candidate WHERE user_id=? AND operation_key=?)'+gate).bind(JSON.stringify(next),next.version,key,a,current.version,a,key,...auth),
      db.prepare('INSERT INTO release_earned_receipts_candidate(user_id,operation_key,fingerprint,version,effect_json) SELECT user_id,?,?,version,? FROM release_earned_economy_candidate WHERE user_id=? AND version=? AND last_operation=?'+gate+' ON CONFLICT(user_id,operation_key) DO NOTHING').bind(key,fingerprint,JSON.stringify(effect),a,next.version,key,...auth)
    ];
    const results=await db.batch(statements);
    check(results.every(r=>r.success),'transaction_failed');
    const changed=results[1].meta?.changes===1;
    const saved=await receipt(a,key);
    if(sessionHash!==null)await read(a); // revoked after a legitimate commit? never return private data
    if(saved){
      check(saved.fingerprint===fingerprint,'operation_id_reused');
      if(!changed)return replay(a,saved,fingerprint);
      return {replayed:false,version:next.version,state:next,effect};
    }
    check(!changed,'missing_receipt');return {conflict:true,version:(await read(a)).version};
  }
  return Object.freeze({
    read,
    async apply(account,input){const c=command(input);return transact(account,'command:'+c.id,JSON.stringify(c),c.baseVersion,s=>mutate(s,c));},
    // Both trusted methods are internal contracts; no HTTP endpoint.
    async beginVerifiedRun(account,{runId,baseVersion}){
      check(sessionHash===null,'internal_only');
      check(typeof runId==='string'&&ID.test(runId)&&int(baseVersion),'invalid_run');
      return transact(account,'run-start:'+runId,JSON.stringify({runId,baseVersion}),baseVersion,consumeEquipment);
    },
    async finishVerifiedRun(account,verified){
      check(sessionHash===null,'internal_only');
      const a=accountId(account);
      check(verified&&typeof verified==='object'&&Object.keys(verified).length===3&&['runId','credits','crystals'].every(k=>Object.hasOwn(verified,k))&&typeof verified.runId==='string'&&ID.test(verified.runId)&&int(verified.credits)&&int(verified.crystals),'invalid_verified_reward');
      const {runId,credits,crystals}=verified;check(!!await receipt(a,'run-start:'+runId),'unknown_run');
      return transact(a,'run-finish:'+runId,JSON.stringify({runId,credits,crystals}),null,s=>creditVerifiedReward(s,credits,crystals));
    }
  });
}
