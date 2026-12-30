// Untrusted, isolated playtest snapshot. Never a source of payment or production ownership.
import {serializeLocalStorage,deserializeCloudSave,LOCAL_SAVE_KEYS} from './save-schema.mjs';
export const TEST_PROGRESS_OPTIONS = Object.freeze({
  worldIds:Object.freeze(['first-flight','amethyst-depth','fire-frontier','ice-abyss','universe-heart','comet-belt']),
  skinIds:Object.freeze(['mint','gold','nebula','pulse','phantom','supernova','shadowGhost','starGuardian']),
  achievementIds:Object.freeze(['first','crystals','gold','clean','combo','winner']),maxLevels:8
});
export const TEST_PROGRESS_KEYS=Object.freeze(LOCAL_SAVE_KEYS.filter(k=>k!=='star-catcher-crystals-migrated-v1'));
const exact=(a,b)=>{
 if(a===b)return true;
 if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
 const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&exact(a[k],b[k]));
};
// Roundtrip rejects unknown fields, coercions, duplicate IDs and invalid bounds.
export function validateTestProgress(save){
 const plan=deserializeCloudSave(save,TEST_PROGRESS_OPTIONS);
 const normalized=serializeLocalStorage({getItem:k=>plan[k]??null},TEST_PROGRESS_OPTIONS);
 if(!exact(save,normalized))throw new TypeError('Invalid test progress');
 return normalized;
}
export function readTestProgress(storage){
 // The preview has temporary Titan access; this must never become ownership.
 const shop=JSON.parse(storage.getItem('star-catcher-shop-v1')??'{"owned":["mint"],"selected":"mint"}');
 if(!shop||!Array.isArray(shop.owned))throw new TypeError('Invalid shop');
 const projected={owned:shop.owned.filter(id=>id!=='astralTitan'),selected:shop.selected==='astralTitan'?'mint':shop.selected??'mint'};
 const data=serializeLocalStorage({getItem:k=>k==='star-catcher-shop-v1'?JSON.stringify(projected):storage.getItem(k)},TEST_PROGRESS_OPTIONS);
 return validateTestProgress(data);
}
export function planTestProgressRestore(save){return deserializeCloudSave(validateTestProgress(save),TEST_PROGRESS_OPTIONS);}
export function createTestProgressSync({request,newId=()=>crypto.randomUUID()}={}){
 if(typeof request!=='function')throw new TypeError('Authenticated request required');
 const path='/sandbox/test-progress',version=n=>Number.isSafeInteger(n)&&n>=0;
 async function load(){
  const response=await request(path,{method:'GET'});if(!response.ok)throw Error('Test progress read failed');
  const data=await response.json();if(data.ok!==true||!version(data.version)||(data.version===0?data.save!==null:!data.save))throw Error('Invalid test progress response');
  return {version:data.version,save:data.save===null?null:validateTestProgress(data.save),updatedAt:data.updatedAt};
 }
 async function upload(save,baseVersion){
  validateTestProgress(save);if(!version(baseVersion))throw TypeError('Invalid base version');
  const clientSaveId=newId();if(typeof clientSaveId!=='string'||!/^[A-Za-z0-9._:-]{1,64}$/.test(clientSaveId))throw TypeError('Invalid save ID');
  const response=await request(path,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({baseVersion,clientSaveId,save})});
  const result=await response.json();
  if(response.status===409&&result.code==='SAVE_VERSION_CONFLICT'&&version(result.version))return {conflict:true,version:result.version};
  if(!response.ok||result.ok!==true||result.clientSaveId!==clientSaveId||result.version!==baseVersion+1)throw Error('Test progress write failed');
  return {conflict:false,version:result.version,updatedAt:result.updatedAt};
 }
 return Object.freeze({load,upload});
}
