import test from 'node:test';
import assert from 'node:assert/strict';
import baseWorker from '../sandbox/entry.mjs';
import {createGoogleSandboxEntry} from '../google-oidc-candidate/google-login.mjs';

// The current preview entry has Google and Yandex, not the mock-only VK adapter.
// A marker-only database double refuses every other read/write, including accounts.
const api='https://star-catcher-sandbox-api.santacinema.workers.dev';
const origin='https://star-catcher-preview.santacinema.workers.dev';
test('current Google preview keeps every VK route closed even with accidental VK/mock flags',async()=>{
 let providerCalls=0;const unexpected=[];
 const db={prepare(sql){
  if(sql.startsWith('SELECT marker FROM sandbox_identity')){
   const q={bind(value){assert.equal(value,'star-catcher-sandbox-v1');return q;},first:async()=>({marker:'star-catcher-sandbox-v1'})};return q;
  }
  if(sql.startsWith('SELECT marker FROM google_oauth_identity'))return {first:async()=>({marker:'star-catcher-google-oauth-v1'})};
  if(sql==='SELECT 1 FROM google_oauth_states LIMIT 0'||sql==='SELECT 1 FROM google_login_tickets LIMIT 0')return {all:async()=>({results:[]})};
  unexpected.push(sql);throw Error('Unexpected database call');
 }};
 const worker=createGoogleSandboxEntry({baseWorker,providerFactory(){providerCalls++;return {
  authorizeUrl(){throw Error('No external redirects in this test');},exchangeAndVerify(){throw Error('No external provider calls in this test');}
 };}});
 const env={SANDBOX_ENABLED:'true',SANDBOX_PREVIEW_ENABLED:'true',SANDBOX_GOOGLE_ENABLED:'true',SANDBOX_DB:db,
  SANDBOX_GOOGLE_CLIENT_ID:'synthetic-google',SANDBOX_GOOGLE_CLIENT_SECRET:'synthetic-google-secret',
  SANDBOX_YANDEX_ENABLED:'true',SANDBOX_YANDEX_CLIENT_ID:'synthetic-yandex',SANDBOX_YANDEX_CLIENT_SECRET:'synthetic-yandex-secret',
  SANDBOX_ADDITIONAL_OAUTH_MOCK_ENABLED:'true',SANDBOX_GOOGLE_MOCK_ENABLED:'true',SANDBOX_VK_MOCK_ENABLED:'true',
  SANDBOX_VK_ENABLED:'true',SANDBOX_VK_CLIENT_ID:'synthetic-vk',SANDBOX_VK_CLIENT_SECRET:'synthetic-vk-secret'};
 const request=(path,method='GET',requestOrigin=origin)=>worker.fetch(new Request(api+path,{method,headers:{Origin:requestOrigin}}),env);
 const discovery=await request('/api/auth/providers');assert.equal(discovery.status,200);assert.deepEqual(await discovery.json(),{yandex:true,google:true});
 for(const [path,method] of [['/auth/vk/start?challenge='+'a'.repeat(64),'GET'],['/auth/vk/callback?state='+'a'.repeat(64)+'&code=synthetic&device_id=synthetic','GET'],['/api/auth/vk/exchange','POST'],['/api/auth/vk/exchange','OPTIONS'],['/auth/vk/link/start','POST'],['/auth/vk/link/complete','POST']]){
  const r=await request(path,method);assert.equal(r.status,404,path);assert.equal(r.headers.get('Location'),null);
  assert.equal((await request(path,method,'https://foreign.invalid')).status,403,path);
 }
 assert.equal(providerCalls,1);assert.deepEqual(unexpected,[]);
});
