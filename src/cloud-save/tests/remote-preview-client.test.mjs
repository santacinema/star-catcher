import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRemotePreviewSession} from '../remote-preview-client.mjs';
const origin='https://star-catcher-preview.santacinema.workers.dev';
const id='remote-preview-'+ 'a'.repeat(16)+'-a',code='b'.repeat(64);
const profile=()=>Response.json({ok:true,user:{id}});
test('isolated HTTPS preview pins both origins and restricts API calls',async()=>{
 const calls=[];const s=createRemotePreviewSession({origin,fetchImpl:async(url,options)=>{calls.push({url,options});return profile()}});
 assert.equal(await s.login(code),id);assert.equal(s.token,undefined);
 assert.equal(calls[0].url,'https://star-catcher-sandbox-api.santacinema.workers.dev/api/me');
 assert.equal(calls[0].options.headers.get('Authorization'),'Bearer '+code);
 assert.equal(calls[0].options.credentials,'omit');assert.equal(calls[0].options.redirect,'error');
 await assert.rejects(s.request('/sandbox/orders'));await assert.rejects(s.request('/auth/yandex/start'));
 for(const o of ['https://santacinema.github.io','http://star-catcher-preview.santacinema.workers.dev',origin+'/','https://evil.invalid'])assert.throws(()=>createRemotePreviewSession({origin:o}));
 assert.equal(calls.length,1);
});
test('revocation and invalid identities clear memory',async()=>{
 let next=profile;const s=createRemotePreviewSession({origin,fetchImpl:()=>next()});
 await s.login(code);next=()=>new Response(null,{status:401});await s.request('/api/save');assert.equal(s.account(),null);
 next=()=>Response.json({ok:true,user:{id:'real-user'}});await assert.rejects(s.login(code));assert.equal(s.account(),null);
});
