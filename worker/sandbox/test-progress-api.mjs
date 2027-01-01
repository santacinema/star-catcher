import {validateTestProgress} from '../../src/cloud-save/test-progress.mjs';
const MAX_BYTES=8192;
async function boundedJSON(request){
 if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')??''))throw new TypeError('Expected JSON');
 if(!request.body)throw new TypeError('Missing body');
 const len=request.headers.get('Content-Length');if(len!==null&&Number(len)>MAX_BYTES)throw new RangeError('Body too large');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,text='';
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES){await reader.cancel();throw new RangeError('Body too large');}text+=decoder.decode(value,{stream:true});}text+=decoder.decode();return JSON.parse(text);}finally{reader.releaseLock();}
}
export async function testProgressApi(request,db,userId,json){
 if(!userId)return json({error:'unauthorized'},401);
 if(request.method!=='GET'&&request.method!=='PUT')return json({error:'method_not_allowed'},405);
 try{
  if(request.method==='GET'){
   const row=await db.prepare('SELECT save_json,version,updated_at FROM sandbox_test_progress WHERE user_id=?').bind(userId).first();
   return json({ok:true,version:row?.version??0,save:row?validateTestProgress(JSON.parse(row.save_json)):null,updatedAt:row?.updated_at??null});
  }
  let body,save;
  try{body=await boundedJSON(request);if(!body||Array.isArray(body)||Object.keys(body).length!==3||!Number.isSafeInteger(body.baseVersion)||body.baseVersion<0||body.baseVersion>=Number.MAX_SAFE_INTEGER||typeof body.clientSaveId!=='string'||!/^[A-Za-z0-9._:-]{1,64}$/.test(body.clientSaveId))throw new TypeError('Invalid envelope');save=validateTestProgress(body.save);}catch(e){return json({error:'invalid_test_progress'},e instanceof RangeError?413:400);}
  const serialized=JSON.stringify(save);
  const row=body.baseVersion===0
   ?await db.prepare('INSERT INTO sandbox_test_progress(user_id,save_json,version) VALUES(?,?,1) ON CONFLICT(user_id) DO NOTHING RETURNING version,updated_at').bind(userId,serialized).first()
   :await db.prepare('UPDATE sandbox_test_progress SET save_json=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND version=? RETURNING version,updated_at').bind(serialized,userId,body.baseVersion).first();
  if(!row){const current=await db.prepare('SELECT version FROM sandbox_test_progress WHERE user_id=?').bind(userId).first();return json({code:'SAVE_VERSION_CONFLICT',version:current?.version??0},409);}
  return json({ok:true,version:row.version,updatedAt:row.updated_at,clientSaveId:body.clientSaveId});
 }catch{return json({error:'sandbox_test_progress_unavailable'},503);}
}
