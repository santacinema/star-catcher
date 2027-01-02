// Disposable D1 adapter candidate. Not imported by worker.mjs or any public route.
import {initial,command,mutate,check,int,ID,ACCOUNT,consumeEquipment,creditVerifiedReward} from './release-earned-economy.mjs';
import {RULESET,TICK_RATE,stageRules,freshCarry,replayStage} from '../../src/cloud-save/release-run-replay.mjs';
const REPLAY_RUN_TTL=300; // candidate policy; no live issuance
function accountId(account){check(typeof account==='string'&&ACCOUNT.test(account),'invalid_account');return account;}
const clone=x=>structuredClone(x);
export function createEarnedEconomyD1Candidate(db,{sessionHash=null,now=()=>Math.floor(Date.now()/1000),replayRuns=false,randomSeed=()=>crypto.getRandomValues(new Uint32Array(1))[0]||1}={}){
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
  async function transact(a,key,fingerprint,base,change,{notAfter=null}={}){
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
    const deadline=notAfter===null?'':' AND max(?,unixepoch())<?',deadlineArgs=notAfter===null?[]:[time,notAfter];
    const statements=[
      db.prepare('INSERT INTO release_earned_economy_candidate(user_id,state_json,version,last_operation) SELECT id,?,0,NULL FROM release_users WHERE id=?'+gate+' ON CONFLICT(user_id) DO NOTHING').bind(JSON.stringify(initial()),a,...auth),
      db.prepare('UPDATE release_earned_economy_candidate SET state_json=?,version=?,last_operation=? WHERE user_id=? AND version=? AND NOT EXISTS(SELECT 1 FROM release_earned_receipts_candidate WHERE user_id=? AND operation_key=?)'+gate+deadline).bind(JSON.stringify(next),next.version,key,a,current.version,a,key,...auth,...deadlineArgs),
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
  const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
  const runId=v=>typeof v==='string'&&ID.test(v);
  const allowReplay=()=>check(replayRuns===true&&sessionHash!==null,'replay_disabled');
  async function issueReplayRun(account,input){
    allowReplay();const a=accountId(account);
    check(exact(input,['id','baseVersion','stage','previousRunId'])&&runId(input.id)&&int(input.baseVersion)&&(input.previousRunId===null||runId(input.previousRunId)),'invalid_run_request');
    stageRules(input.stage);
    const {id,baseVersion,stage,previousRunId}=input,key='replay-start:'+id,fingerprint=JSON.stringify({id,baseVersion,stage,previousRunId});
    const old=await receipt(a,key);if(old)return replay(a,old,fingerprint);
    const current=await read(a);
    if(current.version!==baseVersion){const raced=await receipt(a,key);return raced?replay(a,raced,fingerprint):{conflict:true,version:current.version};}
    // All starts/finishes advance wallet CAS. Reading the revision before these
    // eligibility checks makes any concurrent change invalidate the start.
    const live=await db.prepare("SELECT r.operation_key FROM release_earned_receipts_candidate r WHERE r.user_id=? AND r.operation_key GLOB 'replay-start:*' AND json_extract(r.effect_json,'$.expiresAt')>max(?,unixepoch()) AND NOT EXISTS(SELECT 1 FROM release_earned_receipts_candidate f WHERE f.user_id=r.user_id AND f.operation_key='replay-finish:'||substr(r.operation_key,14)) LIMIT 1").bind(a,now()).first();
    if(live){const raced=await receipt(a,key);if(raced)return replay(a,raced,fingerprint);throw Error('run_already_active');}
    let carry=freshCarry();
    if(previousRunId!==null){
      const prev=await receipt(a,'replay-finish:'+previousRunId);check(!!prev,'unknown_previous_run');const result=JSON.parse(prev.effect_json).result;
      check(result?.status==='completed'&&result.stage===stage-1&&result.carry,'invalid_continuation');carry=result.carry;
    }else if(stage>1){
      const progress=await db.prepare("SELECT COALESCE(MAX(json_extract(effect_json,'$.result.stage')),0) AS completed FROM release_earned_receipts_candidate WHERE user_id=? AND operation_key GLOB 'replay-finish:*' AND json_extract(effect_json,'$.result.status')='completed'").bind(a).first();
      check(progress.completed>=stage-1,'stage_locked');
    }
    return transact(a,key,fingerprint,baseVersion,s=>{
      const active=consumeEquipment(s),issuedAt=now(),seed=randomSeed();check(int(seed)&&seed>0&&seed<=0xffffffff,'invalid_server_seed');
      return {id,issuedAt,expiresAt:issuedAt+REPLAY_RUN_TTL,spec:{ruleset:RULESET,stage,seed,ship:s.selected,tier:s.upgrades[s.selected]||0,active,carry}};
    });
  }
  async function finishReplayRun(account,input){
    allowReplay();const a=accountId(account);check(exact(input,['id','frames'])&&runId(input.id)&&Array.isArray(input.frames)&&input.frames.length>0&&input.frames.length<=35*TICK_RATE&&input.frames.every(f=>Array.isArray(f)&&f.length===3&&[-1,0,1].includes(f[0])&&Number.isSafeInteger(f[1])&&f[1]>=-1&&f[1]<=7220&&[0,1].includes(f[2])),'invalid_run_proof');
    // Keep an immutable bounded copy; no mutable caller claims between awaits.
    const id=input.id,frames=clone(input.frames);
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(frames)))),n=>n.toString(16).padStart(2,'0')).join('');
    const key='replay-finish:'+id,fingerprint=JSON.stringify({id,digest});
    const old=await receipt(a,key);if(old)return replay(a,old,fingerprint);
    const started=await receipt(a,'replay-start:'+id);check(!!started,'unknown_run');const issued=JSON.parse(started.effect_json);
    check(now()<issued.expiresAt,'run_expired');
    const result=replayStage(issued.spec,frames);
    // The integer wall clock permits <1s rounding; it rejects accelerated
    // submissions. Bots using valid input traces are not ruled out.
    check(now()-issued.issuedAt>=Math.floor(result.ticks/TICK_RATE),'run_too_fast');
    return transact(a,key,fingerprint,null,s=>{creditVerifiedReward(s,result.reward.credits,result.reward.crystals);return {result};},{notAfter:issued.expiresAt});
  }
  // One authenticated SQL snapshot of wallet and committed run receipts.
  // Never count unverified legacy saves or arbitrary client achievement claims.
  async function readVerifiedProfile(account){
    allowReplay();const a=accountId(account);
    const row=await db.prepare(`WITH results AS (
      SELECT json_extract(effect_json,'$.result') AS r FROM release_earned_receipts_candidate WHERE user_id=? AND operation_key GLOB 'replay-finish:*'
    ), summary AS (
      SELECT COALESCE(MAX(CASE WHEN json_extract(r,'$.status')='completed' THEN json_extract(r,'$.stage') ELSE 0 END),0) AS completed,
        COALESCE(MAX(json_extract(r,'$.score')),0) AS best,
        COALESCE(SUM(json_extract(r,'$.stats.crystals')),0) AS crystals,
        COALESCE(SUM(json_extract(r,'$.stats.gold')),0) AS gold,
        COALESCE(MAX(EXISTS(SELECT 1 FROM json_each(r,'$.achievements') WHERE value='first')),0) AS first,
        COALESCE(MAX(EXISTS(SELECT 1 FROM json_each(r,'$.achievements') WHERE value='combo')),0) AS combo,
        COALESCE(MAX(EXISTS(SELECT 1 FROM json_each(r,'$.achievements') WHERE value='clean')),0) AS clean,
        COALESCE(MAX(EXISTS(SELECT 1 FROM json_each(r,'$.achievements') WHERE value='winner')),0) AS winner FROM results
    ) SELECT e.state_json,e.version,s.* FROM release_users u LEFT JOIN release_earned_economy_candidate e ON e.user_id=u.id CROSS JOIN summary s WHERE u.id=?`+gate).bind(a,a,...bindGate(a,now())).first();
    check(!!row,'unauthorized');
    const state=row.version===null?initial():JSON.parse(row.state_json);
    check(int(state.version)&&(row.version===null||state.version===row.version),'invalid_persisted_state');
    check([row.completed,row.best,row.crystals,row.gold].every(int)&&row.completed<=8,'invalid_persisted_progress');
    const unlocked=['first','crystals','gold','clean','combo','winner'].filter(k=>k==='crystals'?row.crystals>=10:k==='gold'?row.gold>=5:row[k]===1);
    return {state,progress:{completed:row.completed,bestScore:row.best,achievements:{unlocked,crystals:row.crystals,gold:row.gold}}};
  }
  return Object.freeze({
    read,issueReplayRun,finishReplayRun,readVerifiedProfile,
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
