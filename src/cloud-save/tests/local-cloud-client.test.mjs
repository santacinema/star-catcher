import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createLocalCloudSession} from '../local-cloud-client.mjs';
const origin='http://127.0.0.1:41234',code='a'.repeat(64),response=()=>Response.json({ok:true,user:{id:'preview-player-a'}});
test('client pins loopback and allowed paths, does not persist or expose code',async()=>{
 const calls=[];const s=createLocalCloudSession({origin,fetchImpl:async(url,options)=>{calls.push({url,options});return response()}});
 assert.equal(await s.login(code),'preview-player-a');assert.equal(s.token,undefined);assert.equal(calls[0].url,origin+'/api/me');assert.equal(calls[0].options.headers.get('Authorization'),'Bearer '+code);assert.equal(calls[0].options.redirect,'error');assert.equal(calls[0].options.credentials,'omit');assert.equal(calls[0].options.cache,'no-store');
 await assert.rejects(s.request('/sandbox/orders'));await assert.rejects(s.request('https://evil.invalid/api/me'));assert.equal(calls.length,1);
 for(const value of ['https://127.0.0.1:41234','http://localhost:41234','http://127.0.0.1:41234/x','http://192.168.1.1:41234'])assert.throws(()=>createLocalCloudSession({origin:value}));
 s.clear();await assert.rejects(s.request('/api/save'));assert.equal(s.account(),null);
});
test('revoked or rejected sessions fail closed and cannot leak a stale login',async()=>{
 let next=()=>response();const s=createLocalCloudSession({origin,fetchImpl:()=>next()});await s.login(code);
 next=()=>new Response(null,{status:401});await s.request('/api/save');assert.equal(s.account(),null);await assert.rejects(s.request('/api/save'));
 next=()=>Response.json({ok:true,user:{id:'real-user'}});await assert.rejects(s.login(code));assert.equal(s.account(),null);
 let finish;next=()=>new Promise(resolve=>{finish=resolve});const pending=s.login(code);s.clear();finish(response());await assert.rejects(pending);assert.equal(s.account(),null);
});
