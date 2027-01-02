// Disabled by default. Not imported by the public game; backend contract must be
// implemented and verified in a separate release environment before enabling.
import {createSafeSync} from './safe-sync.mjs';
import {createEarnedEconomyClient} from './release-earned-economy-client.mjs';

import {RELEASE_PROFILES} from './release-profiles.mjs';
const HEX = /^[a-f0-9]{64}$/;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const TTL = 15 * 60 * 1000;
const PROOF_TTL = 10 * 60 * 1000;
const PROVIDERS = Object.freeze({yandex:{ticket:'auth_ticket',exchange:'/api/auth/exchange'},google:{ticket:'google_ticket',exchange:'/api/auth/google/exchange'}});
const hex = bytes => Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');

export function createReleaseAccountClient({enabled=false,profile='production',win=globalThis.window,fetchImpl=globalThis.fetch,now=Date.now,earnedEconomy=false,earnedReplay=false}={}) {
  if(!Object.hasOwn(RELEASE_PROFILES,profile))throw Error('Unknown release profile');
  const {app:APP,api:API}=RELEASE_PROFILES[profile];
  const earnedEnabled=profile==='preview'&&earnedEconomy===true,replayEnabled=earnedEnabled&&earnedReplay===true;
  const PROOF='star-catcher-release-oauth-proof-v1'+(profile==='preview'?'-preview':'');
  let token=null, account=null, expires=0, generation=0, pending=false;
  function clear(){token=null;account=null;expires=0;pending=false;generation++;}
  function active(){if(token && now()>=expires)clear();return Boolean(token && account);}
  function checkEnabled(){
    if(enabled!==true)throw Error('Release accounts disabled');
    const url=new URL(win.location.href);
    if(url.origin+url.pathname!==APP || url.username || url.password)throw Error('Invalid release origin or path');
  }
  function guard(g){if(g!==generation)throw Error('Session superseded');}
  function transport(path,options={}){
    return fetchImpl(API+path,{...options,cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(10000)});
  }
  async function providerAvailability(){
    checkEnabled();
    const r=await transport('/api/auth/providers');
    if(!r.ok)return {yandex:false,google:false};
    const data=await r.json();
    return {yandex:data.yandex===true,google:data.google===true};
  }
  async function start(provider,{choose=false}={}){
    checkEnabled();
    if(!Object.hasOwn(PROVIDERS,provider))throw Error('Unsupported provider');
    if(active()||pending)throw Error('Log out or finish sign-in first');
    clear();pending=true;
    const g=generation;
    try{
      const verifier=hex(crypto.getRandomValues(new Uint8Array(32)));
      const challenge=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
      guard(g);
      win.sessionStorage.setItem(PROOF,JSON.stringify({provider,verifier,createdAt:now()}));
      win.location.assign(API+'/auth/'+provider+'/start?challenge='+challenge+(provider==='yandex'&&choose===true?'&choose=1':''));
    }catch(error){if(g===generation){win.sessionStorage.removeItem(PROOF);clear();}throw error;}
  }
  async function exchangeFromLocation(){
    checkEnabled();
    const u=new URL(win.location.href), params=new URLSearchParams(u.hash.slice(1));
    const known=['auth_ticket','google_ticket','login_error'];
    const queryTicket=known.some(k=>u.searchParams.has(k));
    if(!queryTicket&&!known.some(k=>params.has(k)))return false;
    // Remove credentials from the address before any asynchronous work.
    clear();pending=true;
    const g=generation;
    try{
      win.history.replaceState(win.history.state,'','/star-catcher/');
      const raw=win.sessionStorage.getItem(PROOF);
      win.sessionStorage.removeItem(PROOF);
      if(queryTicket||params.size!==1||params.has('login_error'))throw Error('Invalid or cancelled login');
      const provider=params.has('google_ticket')?'google':'yandex';
      const spec=PROVIDERS[provider],ticket=params.get(spec.ticket);
      let proof;
      try{proof=JSON.parse(raw);}catch{throw Error('Invalid browser proof');}
      if(!HEX.test(ticket??'')||proof?.provider!==provider||!HEX.test(proof?.verifier??'')||
         !Number.isSafeInteger(proof.createdAt)||proof.createdAt>now()||now()-proof.createdAt>=PROOF_TTL)throw Error('Invalid browser proof');
      const r=await transport(spec.exchange,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket,verifier:proof.verifier})});
      if(!r.ok)throw Error('Ticket exchange failed');
      const data=await r.json();guard(g);
      const expiry=data.expiresAt*1000;
      if(data.ok!==true||data.tokenType!=='Bearer'||!HEX.test(data.accessToken??'')||
         !Number.isSafeInteger(data.expiresAt)||expiry<=now()||expiry>now()+TTL)throw Error('Invalid session');
      const meResponse=await transport('/api/me',{method:'GET',headers:{Authorization:'Bearer '+data.accessToken}});
      if(!meResponse.ok)throw Error('Profile unavailable');
      const me=await meResponse.json();guard(g);
      if(expiry<=now()||me.ok!==true||!UUID.test(me.user?.id??''))throw Error('Invalid account');
      token=data.accessToken;account=me.user.id;expires=expiry;pending=false;
      return true;
    }catch(error){if(g===generation)clear();throw error;}
  }
  async function request(path,options={},g=generation){
    checkEnabled();guard(g);
    const method=options.method??'GET';
    const earnedRequest=earnedEnabled&&(path==='/api/earned-economy'&&method==='GET'||path==='/api/earned-economy/command'&&method==='POST'||replayEnabled&&(path==='/api/earned-economy/profile'&&method==='GET'||['/api/earned-economy/run/start','/api/earned-economy/run/finish'].includes(path)&&method==='POST'));
    if(!(earnedRequest||path==='/api/save'&&['GET','PUT'].includes(method)||path==='/api/logout'&&method==='POST'))throw Error('Unsupported release route');
    if(!active())throw Error('Active account required');
    const headers=new Headers();
    headers.set('Authorization','Bearer '+token);
    const hasBody=method==='PUT'||earnedRequest&&method==='POST';
    if(hasBody)headers.set('Content-Type','application/json');
    const response=await transport(path,{method,headers,...(hasBody?{body:options.body}:{})});
    guard(g);
    if(response.status===401){clear();throw Error('Session expired');}
    if(!active())throw Error('Session expired');
    return response;
  }
  // Bind reads/writes to the current session, even across delayed response.json().
  // A stale result cannot be acted on after switching accounts.
  function sync(){
    checkEnabled();
    if(!active())throw Error('Active account required');
    const g=generation;
    const scoped=createSafeSync({request:(path,opts)=>request(path,opts,g)});
    const finish=async promise=>{const result=await promise;guard(g);if(!active())throw Error('Session expired');return result;};
    return Object.freeze({account,load:()=>finish(scoped.load()),upload:(save,version)=>finish(scoped.upload(save,version))});
  }
  function economy(){
    checkEnabled();if(!earnedEnabled||!active())throw Error('Earned economy disabled or inactive');
    const g=generation,scoped=createEarnedEconomyClient({request:(path,opts)=>request(path,opts,g),replayRuns:replayEnabled});
    const finish=async p=>{const result=await p;guard(g);if(!active())throw Error('Session expired');return result;};
    return Object.freeze({account,load:()=>finish(scoped.load()),execute:(action,base,id)=>finish(scoped.execute(action,base,id)),loadProfile:()=>finish(scoped.loadProfile()),issueRun:input=>finish(scoped.issueRun(input)),finishRun:proof=>finish(scoped.finishRun(proof))});
  }
  async function logout(){
    const g=generation;
    try{if(active()){const response=await request('/api/logout',{method:'POST'},g);if(!response.ok)throw Error('Server logout failed');}}
    finally{if(g===generation){clear();win.sessionStorage.removeItem(PROOF);}}
  }
  return Object.freeze({providerAvailability,start,exchangeFromLocation,sync,economy,logout,account:()=>active()?account:null});
}
