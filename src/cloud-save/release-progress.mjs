// Preview-only coordinator. Explicit alignment, non-economic projection, CAS.
// Never bind a different user's local progress to an account automatically.
import {validateSafeSave,planSafeRestore,ALL_SYNC_KEYS,syncKeysFor,resolveRestore} from './safe-sync.mjs';
export const OWNER_KEY='star-catcher-release-progress-owner-v1';
export const BACKUP_KEY='star-catcher-release-progress-backup-v1';
export const PENDING_KEY='star-catcher-release-progress-pending-v1';
export const AUTOSAVE_MS=15000;
const idPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const equal=(a,b)=>a!==null&&b!==null&&JSON.stringify(planSafeRestore(a))===JSON.stringify(planSafeRestore(b));
const clone=save=>JSON.parse(JSON.stringify(validateSafeSave(save)));
const validRemote=r=>r&&Number.isSafeInteger(r.version)&&r.version>=0&&(r.version===0?r.save===null:r.save!==null);
// A crash can happen between three localStorage writes. Before initializing the
// next preview game under its exclusive document lock, roll back that journal.
export function recoverInterruptedRestore(storage){
  const pending=storage.getItem(PENDING_KEY);
  if(pending===null)return false;
  const b=JSON.parse(pending);
  let keys;try{keys=syncKeysFor(b.save);}catch{throw Error('invalid recovery journal');}
  if(b?.version!==1||!b.raw||Object.keys(b.raw).length!==keys.length||
     keys.some(k=>!Object.hasOwn(b.raw,k)||(b.raw[k]!==null&&typeof b.raw[k]!=='string'))||
     (b.owner!==null&&!idPattern.test(b.owner??'')))throw Error('invalid recovery journal');
  validateSafeSave(b.save);
  for(const k of keys){if(b.raw[k]===null)storage.removeItem(k);else storage.setItem(k,b.raw[k]);}
  if(b.owner===null)storage.removeItem(OWNER_KEY);else storage.setItem(OWNER_KEY,b.owner);
  if(keys.some(k=>storage.getItem(k)!==b.raw[k])||storage.getItem(OWNER_KEY)!==b.owner)throw Error('recovery failed');
  storage.removeItem(PENDING_KEY);
  if(storage.getItem(PENDING_KEY)!==null)throw Error('recovery journal still present');
  return true;
}
export function createReleaseProgress({client,storage,bridge,onChange=()=>{},now=Date.now}){
  let reviewed=null,aligned=null,pending=false,blocked=false,notice='',generation=0;
  const account=()=>client.account();
  const read=()=>clone(bridge.read());
  const owner=()=>{const v=storage.getItem(OWNER_KEY);if(v!==null&&!idPattern.test(v))throw Error('invalid-owner');return v;};
  const canWrite=()=>{try{return !blocked&&bridge.writable===true&&storage.getItem(PENDING_KEY)===null;}catch{return false;}};
  const stop=(reason='')=>{generation++;aligned=null;reviewed=null;notice=reason;};
  const notify=()=>onChange();
  const target=(local,remote)=>resolveRestore(local,remote);
  const canRestore=(local,remote)=>{try{return bridge.canRestore(target(local,remote));}catch{return false;}};
  function invalidate(reason='stopped'){stop(reason);notify();}
  function state(){
    const a=account();let o=null,readable=false;
    try{o=owner();read();readable=true;}catch{}
    const current=reviewed?.account===a&&a!==null?reviewed:null;
    return {notice,pending,blocked:!canWrite(),aligned:!!aligned&&aligned.account===a,
      auto:!!aligned?.auto&&aligned.account===a,foreign:!!o&&o!==a,
      legacyAchievementsBlocked:current?.remote.save?.schemaVersion===1&&current.local?.schemaVersion===2&&!!(current.local.statistics.achievements.unlocked.length||current.local.statistics.achievements.crystals||current.local.statistics.achievements.gold),
      canRestore:!!current?.remote.save&&canWrite()&&readable&&canRestore(current.local,current.remote.save),
      canAdopt:!!current&&canWrite()&&readable&&(!o||o===a),
      review:current?{local:current.local,remote:current.remote}:null};
  }
  function ensure(a,g){if(a!==account()||g!==generation||!canWrite())throw Error('session-changed');}
  async function review(){
    if(pending)throw Error('busy');
    const a=account();if(!a||!idPattern.test(a))throw Error('login-required');
    stop();const g=generation;pending=true;
    try{
      const remote=await client.sync().load();
      if(a!==account()||g!==generation)throw Error('session-changed');
      if(!validRemote(remote))throw Error('invalid-remote');
      const snapshot=remote.save===null?null:clone(remote.save);
      let local=null;try{local=read();}catch{}
      reviewed={account:a,local,remote:{...remote,save:snapshot}};
      return state().review;
    }finally{pending=false;notify();}
  }
  function checkReview(){
    const a=account(),r=reviewed,g=generation;
    if(pending||!r||r.account!==a||!idPattern.test(a??'')||!canWrite())throw Error('review-required');
    if(!equal(read(),r.local))throw Error('local-changed');
    return {a,r,g};
  }
  // Durable backup and rollback before any runtime or storage change. Keep one
  // latest backup; never overwrite it on failed read/validation or quota failure.
  // An unsuccessful rollback blocks further mutations until an explicit reload.
  async function restore(){
    const {a,r,g}=checkReview();
    if(!r.remote.save||!canRestore(r.local,r.remote.save))throw Error('restore-not-safe');
    pending=true;notify();
    try{
      const latest=await client.sync().load();
      ensure(a,g);
      if(!validRemote(latest)||latest.version!==r.remote.version||!equal(latest.save,r.remote.save)){
        stop('conflict');throw Error('cloud-changed');
      }
      if(!equal(read(),r.local)||!canRestore(r.local,r.remote.save))throw Error('local-changed');
      restoreReviewed(a,r,g);
    }finally{pending=false;notify();}
  }
  function restoreReviewed(a,r,g){
    if(!r.remote.save||!canRestore(r.local,r.remote.save))throw Error('restore-not-safe');
    ensure(a,g);
    const previous=read(),restored=target(previous,r.remote.save),keys=syncKeysFor(previous),oldOwner=owner(),raw=Object.fromEntries(keys.map(k=>[k,storage.getItem(k)]));
    const backup={version:1,createdAt:now(),owner:oldOwner,raw,save:previous};
    const serialized=JSON.stringify(backup);
    storage.setItem(BACKUP_KEY,serialized);
    if(storage.getItem(BACKUP_KEY)!==serialized)throw Error('backup-failed');
    const next=planSafeRestore(restored);
    storage.setItem(PENDING_KEY,serialized);
    if(storage.getItem(PENDING_KEY)!==serialized)throw Error('journal-failed');
    try{
      for(const k of keys)storage.setItem(k,next[k]);
      storage.setItem(OWNER_KEY,a);
      for(const k of keys)if(storage.getItem(k)!==next[k])throw Error('write-failed');
      if(owner()!==a)throw Error('write-failed');
      bridge.apply(restored);
      if(!equal(read(),restored))throw Error('runtime-mismatch');
      storage.removeItem(PENDING_KEY);
      if(storage.getItem(PENDING_KEY)!==null)throw Error('journal-failed');
    }catch(error){
      try{
        for(const k of keys){if(raw[k]===null)storage.removeItem(k);else storage.setItem(k,raw[k]);}
        if(oldOwner===null)storage.removeItem(OWNER_KEY);else storage.setItem(OWNER_KEY,oldOwner);
        bridge.apply(previous);
        if(!equal(read(),previous)||owner()!==oldOwner||keys.some(k=>storage.getItem(k)!==raw[k]))throw Error('rollback-failed');
        storage.removeItem(PENDING_KEY);
        if(storage.getItem(PENDING_KEY)!==null)throw Error('rollback-failed');
      }catch{blocked=true;}
      stop(blocked?'rollback-failed':'restore-failed');notify();throw error;
    }
    aligned={account:a,version:r.remote.version,save:clone(restored),auto:false};
    reviewed=null;notice='restored';notify();
  }
  // Explicit approval to replace cloud with local progress or create a first save.
  // Same-account or unowned data only; foreign local snapshots cannot be uploaded.
  async function adopt(){
    const {a,r,g}=checkReview(),o=owner();
    if(o!==null&&o!==a)throw Error('foreign-owner');
    // Claim before the request. If the outcome is uncertain, conservatively retain
    // ownership; another account may not upload it. No token is persisted.
    if(o===null)storage.setItem(OWNER_KEY,a);
    if(owner()!==a)throw Error('claim-failed');
    aligned={account:a,version:r.remote.version,save:r.remote.save,auto:false};
    reviewed=null;
    return write(true,g);
  }
  async function write(force=false,g=generation){
    if(pending||!aligned)return false;
    const a=account(),s=aligned;
    let o;try{o=owner();}catch{invalidate('ownership-changed');return false;}
    if(a!==s.account||!canWrite()||o!==a){invalidate('ownership-changed');return false;}
    let local;try{local=read();}catch{invalidate('invalid-local');return false;}
    if(!force&&equal(local,s.save))return false;
    pending=true;notify();
    try{
      ensure(a,g);
      const result=await client.sync().upload(local,s.version);
      ensure(a,g);
      if(result.conflict){stop('conflict');return false;}
      if(result.version!==s.version+1)throw Error('invalid-version');
      s.version=result.version;s.save=local;
      notice='saved';return true;
    }catch(error){if(g===generation)stop('write-failed');throw error;}
    finally{pending=false;notify();}
  }
  function enableAuto(){
    if(!aligned||pending||!canWrite()||aligned.account!==account()||owner()!==account())throw Error('alignment-required');
    aligned.auto=true;notice='auto-on';notify();
  }
  function disableAuto(){if(aligned){aligned.auto=false;notice='auto-off';notify();}}
  async function tick(){
    if(aligned?.account!==account()){if(aligned)invalidate('session-changed');return false;}
    if(!aligned?.auto||pending)return false;
    try{return await write();}catch{if(aligned)invalidate('write-failed');return false;}
  }
  function externalChange(key){if(key===null||key===OWNER_KEY||key===BACKUP_KEY||key===PENDING_KEY||ALL_SYNC_KEYS.includes(key)){blocked=true;invalidate('another-tab');}}
  function backup(){
    const a=account(),raw=storage.getItem(BACKUP_KEY);
    if(!a||raw===null)return null;
    const b=JSON.parse(raw);
    // A previous account's backup remains on-device but is not exposed to the
    // newly signed-in account. Unowned backups are available to the claimant.
    return b.owner===a||(b.owner===null&&owner()===a)?raw:null;
  }
  return {state,review,restore,adopt,enableAuto,disableAuto,tick,invalidate,externalChange,
    saveNow:()=>write(true),backup};
}
