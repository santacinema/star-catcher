// Run only against the public synthetic sandbox. Codes remain in process memory.
import {randomBytes,createHash,randomUUID} from 'node:crypto';
import {createInterface} from 'node:readline/promises';
import assert from 'node:assert/strict';
const base='https://star-catcher-sandbox-api.santacinema.workers.dev';
const origin=process.argv.includes('--preview')?'https://star-catcher-preview.santacinema.workers.dev':'https://santacinema.github.io';
const runId='remote-smoke-'+randomBytes(8).toString('hex');
const users=[runId+'-a',runId+'-b'];
const tokens=[0,1,2].map(()=>randomBytes(32).toString('hex'));
const hashes=tokens.map(t=>createHash('sha256').update(t).digest('hex'));
const expires=Math.floor(Date.now()/1000)+900;
const headers={'Origin':origin,'Content-Type':'application/json'};
async function call(path,{token,method='GET',body,customOrigin=origin}={}){
 const h={...headers,Origin:customOrigin};if(token)h.Authorization='Bearer '+token;
 const r=await fetch(base+path,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body),redirect:'error',cache:'no-store'});
 return {status:r.status,data:r.status===204?null:await r.json()};
}
const health=await call('/health');assert.equal(health.status,200);assert.equal(health.data.sandbox,true);
assert.equal((await call('/api/save')).status,401);assert.equal((await call('/api/save',{customOrigin:'https://invalid.example'})).status,403);assert.equal((await call('/auth/yandex/start')).status,404);console.log('PUBLIC_GUARDS_PASS');
console.log('SQL_USERS',`INSERT INTO users(id) ${users.map(u=>`SELECT '${u}' FROM sandbox_identity WHERE marker='star-catcher-sandbox-v1'`).join(' UNION ALL ')};`);
console.log('SQL_SESSIONS',`INSERT INTO sessions(id,user_id,token_hash,expires_at) ${hashes.map((h,i)=>`SELECT '${runId}-${i}','${users[i===2?1:0]}','${h}',${expires} FROM sandbox_identity WHERE marker='star-catcher-sandbox-v1'`).join(' UNION ALL ')};`);
const rl=createInterface({input:process.stdin,output:process.stdout});const timer=setTimeout(()=>rl.close(),600000).unref();
const answer=await rl.question('Seed only the sandbox D1, then enter go: ');rl.close();clearTimeout(timer);if(answer.trim()!=='go')throw Error('Cancelled');
try{
 for(let i=0;i<3;i++){const r=await call('/api/me',{token:tokens[i]});assert.equal(r.status,200);assert.equal(r.data.user.id,users[i===2?1:0]);}
 const save={schemaVersion:1,progress:{galaxy:{completed:2,selectedWorldId:'first-flight'}},settings:{graphicsQuality:'balanced'},statistics:{bestScore:321}};
 const payload=v=>({schemaVersion:1,baseVersion:v,clientSaveId:randomUUID(),save});
 const before=await call('/api/save',{token:tokens[0]});assert.equal(before.data.version,0);
 const write=await call('/api/save',{token:tokens[0],method:'PUT',body:payload(0)});assert.equal(write.status,200);assert.equal(write.data.version,1);
 const read=await call('/api/save',{token:tokens[1]});assert.equal(read.data.version,1);assert.deepEqual(read.data.save,save);
 assert.equal((await call('/api/save',{token:tokens[2]})).data.save,null);
 assert.equal((await call('/api/save',{token:tokens[1],method:'PUT',body:payload(0)})).status,409);
 assert.equal((await call('/sandbox/entitlements',{token:tokens[0]})).data.entitlements.length,0);
 assert.equal((await call('/sandbox/orders',{token:tokens[0],method:'POST',body:{sku:'astral_titan',amountMinor:1,idempotencyKey:runId}})).status,400);
 console.log('REMOTE_TEST_PASS: same-account two-session save version 1; separate account empty; stale CAS rejected; entitlement empty; client price rejected');
}finally{
 for(const token of tokens){try{const r=await call('/api/logout',{token,method:'POST'});const check=await call('/api/me',{token});console.log('REVOKE',r.status,check.status)}catch{console.log('REVOKE_CHECK_FAILED')}}
}
