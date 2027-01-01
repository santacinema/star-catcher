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
test('OAuth removes ticket and transaction proof before exchange and keeps access in memory',async()=>{
 const ticket='a'.repeat(64),verifier='b'.repeat(64),token='c'.repeat(64),id='12345678-1234-1234-1234-123456789abc';
 const data=new Map([['star-catcher-preview-oauth-verifier-v1',verifier]]);
 const win={location:{href:origin+'/#auth_ticket='+ticket},history:{state:null,replaceState(_a,_b,path){win.location.href=origin+path}},sessionStorage:{getItem:k=>data.get(k),removeItem:k=>data.delete(k),setItem:(k,v)=>data.set(k,v)}};
 let calls=0,now=1000;
 const s=createRemotePreviewSession({origin,now:()=>now,fetchImpl:async(url,opts)=>{
  calls++;assert.equal(win.location.href,origin+'/');assert.equal(data.size,0);
  if(url.endsWith('/api/auth/exchange')){assert.deepEqual(JSON.parse(opts.body),{ticket,verifier});return Response.json({ok:true,tokenType:'Bearer',accessToken:token,expiresAt:100});}
  assert.equal(opts.headers.get('Authorization'),'Bearer '+token);return Response.json({ok:true,user:{id}});
 }});
 assert.equal(await s.exchangeFromLocation(win),true);assert.equal(s.account(),id);assert.equal(s.token,undefined);assert.equal(calls,2);
 assert.equal(s.expiresAt(),100000);now=100000;assert.equal(s.expiresAt(),null);assert.equal(s.account(),null);
});
test('unbound fragment is rejected before any network call',async()=>{
 const win={location:{href:origin+'/#auth_ticket='+'a'.repeat(64)},history:{replaceState(){win.location.href=origin+'/'}},sessionStorage:{getItem:()=>null,removeItem(){}}};
 const s=createRemotePreviewSession({origin,fetchImpl:()=>{throw Error('must not fetch')}});
 await assert.rejects(s.exchangeFromLocation(win),/Invalid or cancelled/);assert.equal(win.location.href,origin+'/');assert.equal(s.account(),null);
});
test('account choice sends only the isolated choose flag and retains browser proof',async()=>{
 const data=new Map(),urls=[];
 const win={location:{assign:url=>urls.push(new URL(url))},sessionStorage:{setItem:(k,v)=>data.set(k,v)}};
 const s=createRemotePreviewSession({origin,fetchImpl:()=>{throw Error('navigation only')}});
 await s.startYandex(win);assert.equal(urls[0].searchParams.has('choose'),false);
 await s.startYandex(win,{choose:true});assert.equal(urls[1].searchParams.get('choose'),'1');
 assert.equal(urls[1].origin,'https://star-catcher-sandbox-api.santacinema.workers.dev');
 assert.equal(urls[1].pathname,'/auth/yandex/start');
 assert.match(urls[1].searchParams.get('challenge'),/^[a-f0-9]{64}$/);
 assert.equal(data.size,1);assert.notEqual([...data.values()][0],urls[1].searchParams.get('challenge'));
});
test('Google discovery, browser proof, distinct exchange, duplicate/foreign fragments fail',async()=>{
 const ticket='a'.repeat(64),token='c'.repeat(64),id='12345678-1234-1234-1234-123456789abc',data=new Map(),calls=[];
 const win={location:{href:origin+'/',assign(u){calls.push(new URL(u))}},history:{replaceState(){win.location.href=origin+'/'}},sessionStorage:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}};
 const s=createRemotePreviewSession({origin,now:()=>1000,fetchImpl:async(url,opts)=>{
  if(url.endsWith('/providers'))return Response.json({yandex:true,google:true});
  assert.equal(data.size,0);assert.equal(win.location.href,origin+'/');
  if(url.endsWith('/api/auth/google/exchange')){assert.equal(JSON.parse(opts.body).ticket,ticket);return Response.json({ok:true,tokenType:'Bearer',accessToken:token,expiresAt:100});}
  assert.ok(url.endsWith('/api/me'));return Response.json({ok:true,user:{id}});
 }});
 assert.deepEqual(await s.providerAvailability(),{yandex:true,google:true});await s.startGoogle(win);assert.equal(calls[0].pathname,'/auth/google/start');assert.match(calls[0].searchParams.get('challenge'),/^[a-f0-9]{64}$/);
 assert.equal(data.size,1);win.location.href=origin+'/#google_ticket='+ticket;assert.equal(await s.exchangeFromLocation(win),true);assert.equal(s.account(),id);
 await s.startGoogle(win);win.location.href=origin+'/#auth_ticket='+ticket+'&google_ticket='+ticket;await assert.rejects(s.exchangeFromLocation(win));assert.equal(data.size,0);
 await s.startYandex(win);win.location.href=origin+'/#google_ticket='+ticket;await assert.rejects(s.exchangeFromLocation(win));assert.equal(data.size,0);
});
